// Medication & Refill Management service (owner: Ahmed Yasser)
//
// Business logic:
//   - a schedule = dose amount + unit + 1 to 6 times a day + start date + duration (or ongoing)
//   - stock goes DOWN when a dose is taken (called by the Adherence service) and UP with a refill
//   - run-out date = today + floor(stock / daily usage); "low stock" when 3 days or less are left
//   - medicine names are looked up in the openFDA drug label API (external service)
const { sql } = require('../db');
const { HttpError } = require('../utils/errors');
const family = require('./familyService');
const drugCache = require('./drugCache');
const { audit } = require('../middleware/security');

const LOW_STOCK_DAYS = 3;
const OPENFDA_URL = 'https://api.fda.gov/drug/label.json';

// ---------- helpers ----------

function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Turns a database row into the JSON the API returns, including the stock calculations.
function toJson(row) {
  const dailyUsage = row.dose_amount * row.times.length;
  const daysLeft = Math.floor(row.stock_qty / dailyUsage);
  const finished = row.end_date !== null && row.end_date < row.today;
  const active = row.status === 'active' && !finished;
  return {
    id: row.id,
    memberId: row.member_id,
    name: row.name,
    openfdaId: row.openfda_id,
    doseAmount: row.dose_amount,
    unit: row.unit,
    times: row.times,
    startDate: row.start_date,
    endDate: row.end_date,
    durationDays: row.end_date ? Math.round((Date.parse(row.end_date) - Date.parse(row.start_date)) / 864e5) + 1 : null,
    status: row.status === 'stopped' ? 'stopped' : finished ? 'finished' : 'active',
    stockQty: row.stock_qty,
    dailyUsage,
    daysLeft,
    runOutDate: active ? addDays(row.today, daysLeft) : null,
    lowStock: active && daysLeft <= LOW_STOCK_DAYS
  };
}

// All reads go through this one SELECT so the JSON always has the same fields.
// Numbers and dates are converted in SQL so both database drivers return the same types.
async function fetchMedications({ id = null, memberId = null }) {
  return sql`
    SELECT md.id, md.member_id, md.name, md.openfda_id, md.dose_amount::float8 AS dose_amount, md.unit,
      array(SELECT to_char(t, 'HH24:MI') FROM unnest(md.times) t ORDER BY t) AS times,
      to_char(md.start_date, 'YYYY-MM-DD') AS start_date, to_char(md.end_date, 'YYYY-MM-DD') AS end_date,
      md.stock_qty::float8 AS stock_qty, md.status, md.refill_alert_sent, m.family_id,
      to_char((now() AT TIME ZONE f.time_zone)::date, 'YYYY-MM-DD') AS today
    FROM medications md JOIN members m ON m.id = md.member_id JOIN families f ON f.id = m.family_id
    WHERE (${id}::int IS NULL OR md.id = ${id}::int) AND (${memberId}::int IS NULL OR md.member_id = ${memberId}::int)
    ORDER BY md.status, md.name, md.id`;
}

// Loads one medicine and checks (through the Family service) that this user may see / change it.
async function loadWithAccess(membership, medicationId, { write = false } = {}) {
  const rows = await fetchMedications({ id: medicationId });
  if (!rows.length || rows[0].family_id !== membership?.familyId) {
    family.requireFamily(membership);
    throw new HttpError(404, 'MEDICATION_NOT_FOUND', 'Medicine not found.');
  }
  await family.canAccessMember(membership, rows[0].member_id, { write });
  return rows[0];
}

// The controller has already checked every field. Here we clean the values (like the lab services)
// and work out what is stored: the start date (default today) and the end date from the duration.
function buildSchedule(fields, today) {
  const startDate = fields.startDate || today;
  return {
    name: fields.name.trim(),
    openfdaId: fields.openfdaId || null,
    doseAmount: fields.doseAmount,
    unit: fields.unit,
    times: [...fields.times].sort(),
    startDate,
    endDate: fields.durationDays ? addDays(startDate, fields.durationDays - 1) : null
  };
}

async function familyToday(membership) {
  const rows = await sql`SELECT to_char((now() AT TIME ZONE ${membership.timeZone})::date, 'YYYY-MM-DD') AS today`;
  return rows[0].today;
}

// ---------- functions used by the routes ----------

// Function 1: medicine lookup through openFDA. A slow or broken openFDA must never break our app:
// after 3 seconds we give up and answer 502, and the form still lets the user type the name.
async function searchMedicines(query) {
  // Keep only letters, digits, spaces and dashes, and search for the first word.
  const term = query.replace(/[^a-zA-Z0-9 -]/g, '').trim().split(/\s+/)[0];
  if (!term || term.length < 2) return [];
  const key = term.toLowerCase();

  // Floci/AWS: answer from the DynamoDB cache when this word was searched in the last 24 hours.
  const cached = await drugCache.get(key);
  if (cached) {
    console.log(JSON.stringify({ openfda: 'cache hit', term: key }));
    return cached;
  }

  const q = encodeURIComponent(key);
  let url = `${OPENFDA_URL}?search=openfda.brand_name:${q}*+openfda.generic_name:${q}*&limit=20`;
  if (process.env.OPENFDA_API_KEY) url += `&api_key=${encodeURIComponent(process.env.OPENFDA_API_KEY)}`;

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(Number(process.env.OPENFDA_TIMEOUT_MS) || 3000) });
  } catch (error) {
    console.error(JSON.stringify({ openfda: 'unreachable', reason: error.message }));
    throw new HttpError(502, 'EXTERNAL_API_UNAVAILABLE', 'Medicine lookup is not available right now. You can still type the name yourself.');
  }
  if (response.status === 404) return []; // openFDA answers 404 when nothing matches
  if (!response.ok) {
    throw new HttpError(502, 'EXTERNAL_API_UNAVAILABLE', 'Medicine lookup is not available right now. You can still type the name yourself.');
  }
  const data = await response.json();
  const seen = new Set();
  const results = [];
  for (const label of data.results || []) {
    const brand = label.openfda?.brand_name?.[0];
    const generic = label.openfda?.generic_name?.[0];
    const name = brand || generic;
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    results.push({
      name,
      genericName: generic || null,
      openfdaId: label.set_id || null,
      purpose: (label.purpose?.[0] || label.indications_and_usage?.[0] || '').replace(/^purposes?:?\s*/i, '').slice(0, 160) || null
    });
  }
  const top = results.slice(0, 8);
  await drugCache.put(key, top);
  return top;
}

async function listForMember(membership, memberId) {
  await family.canAccessMember(membership, memberId);
  return (await fetchMedications({ memberId })).map(toJson);
}

async function getMedication(membership, medicationId) {
  const row = await loadWithAccess(membership, medicationId);
  const refills = await sql`
    SELECT r.id, r.quantity_added::float8 AS quantity_added, r.refilled_at, u.display_name AS recorded_by
    FROM refills r LEFT JOIN users u ON u.id = r.recorded_by
    WHERE r.medication_id = ${medicationId} ORDER BY r.refilled_at DESC`;
  return {
    ...toJson(row),
    refills: refills.map((r) => ({ id: r.id, quantityAdded: r.quantity_added, refilledAt: r.refilled_at, recordedBy: r.recorded_by }))
  };
}

// Function 2: create, edit and stop schedules
async function createMedication(membership, memberId, fields) {
  await family.canAccessMember(membership, memberId, { write: true });
  const s = buildSchedule(fields, await familyToday(membership));
  const stockQty = fields.stockQty || 0;
  const rows = await sql`
    INSERT INTO medications (member_id, name, openfda_id, dose_amount, unit, times, start_date, end_date, stock_qty)
    VALUES (${memberId}, ${s.name}, ${s.openfdaId}, ${s.doseAmount}, ${s.unit}, ${s.times}::time[],
            ${s.startDate}, ${s.endDate}, ${stockQty})
    RETURNING id`;
  audit('MEDICATION_CREATED', { familyId: membership.familyId, memberId, medicationId: rows[0].id });
  return toJson((await fetchMedications({ id: rows[0].id }))[0]);
}

async function updateMedication(membership, medicationId, fields) {
  const current = await loadWithAccess(membership, medicationId, { write: true });
  if (current.status === 'stopped') throw new HttpError(409, 'MEDICATION_STOPPED', 'This medicine was stopped and cannot be edited.');
  const s = buildSchedule({ ...fields, startDate: fields.startDate || current.start_date }, current.today);
  await sql`
    UPDATE medications SET name = ${s.name}, openfda_id = ${s.openfdaId}, dose_amount = ${s.doseAmount},
      unit = ${s.unit}, times = ${s.times}::time[], start_date = ${s.startDate}, end_date = ${s.endDate}
    WHERE id = ${medicationId}`;
  // The schedule changed: remove future doses that haven't happened yet so they are rebuilt from the new times.
  await require('./adherenceService').removeFutureDoses(medicationId);
  audit('MEDICATION_UPDATED', { familyId: membership.familyId, medicationId });
  return toJson((await fetchMedications({ id: medicationId }))[0]);
}

async function stopMedication(membership, medicationId) {
  const current = await loadWithAccess(membership, medicationId, { write: true });
  if (current.status === 'stopped') throw new HttpError(409, 'MEDICATION_STOPPED', 'This medicine is already stopped.');
  await sql`UPDATE medications SET status = 'stopped', end_date = LEAST(COALESCE(end_date, ${current.today}::date), ${current.today}::date)
            WHERE id = ${medicationId}`;
  await require('./adherenceService').removeFutureDoses(medicationId);
  audit('MEDICATION_STOPPED', { familyId: membership.familyId, medicationId });
  return toJson((await fetchMedications({ id: medicationId }))[0]);
}

// Function 3: refills. The refill row and the new stock are saved in one statement (all or nothing),
// and the low-stock alert is re-armed so the family is warned again next time it runs low.
async function addRefill(membership, user, medicationId, quantity) {
  const current = await loadWithAccess(membership, medicationId, { write: true });
  if (current.status === 'stopped') throw new HttpError(409, 'MEDICATION_STOPPED', 'You cannot refill a stopped medicine.');
  const rows = await sql`
    WITH r AS (
      INSERT INTO refills (medication_id, quantity_added, recorded_by) VALUES (${medicationId}, ${quantity}, ${user.id})
      RETURNING id, refilled_at
    )
    UPDATE medications SET stock_qty = stock_qty + ${quantity}, refill_alert_sent = false
    WHERE id = ${medicationId}
    RETURNING (SELECT id FROM r) AS refill_id, (SELECT refilled_at FROM r) AS refilled_at`;
  audit('REFILL_RECORDED', { familyId: membership.familyId, medicationId, quantity });
  return {
    refill: { id: rows[0].refill_id, quantityAdded: quantity, refilledAt: rows[0].refilled_at },
    medication: toJson((await fetchMedications({ id: medicationId }))[0])
  };
}

// ---------- functions other services call ----------

// Used by the Adherence service to build each day's checklist.
async function getActiveSchedules(familyId, localDate) {
  const rows = await sql`
    SELECT md.id AS medication_id, md.member_id, array(SELECT to_char(t, 'HH24:MI') FROM unnest(md.times) t) AS times
    FROM medications md JOIN members m ON m.id = md.member_id
    WHERE m.family_id = ${familyId} AND md.status = 'active'
      AND md.start_date <= ${localDate}::date AND (md.end_date IS NULL OR md.end_date >= ${localDate}::date)`;
  return rows.map((r) => ({ medicationId: r.medication_id, memberId: r.member_id, times: r.times }));
}

// Used by the Adherence service when a dose is marked as taken. It returns a query that is NOT run yet,
// so the Adherence service can run it in the same transaction as the dose update.
// It only lowers the stock if that dose was marked "taken" in this very transaction
// (confirmed_at = now() is the same moment inside one transaction), so stock can never go down twice.
function deductStockForDoseQuery(doseId) {
  return sql`
    UPDATE medications md SET stock_qty = GREATEST(md.stock_qty - md.dose_amount, 0)
    FROM dose_logs d
    WHERE d.id = ${doseId} AND d.medication_id = md.id AND d.status = 'taken' AND d.confirmed_at = now()
    RETURNING md.id`;
}

async function stockStatus(medicationId) {
  const rows = await fetchMedications({ id: medicationId });
  const m = toJson(rows[0]);
  return { medicationId, stockQty: m.stockQty, daysLeft: m.daysLeft, runOutDate: m.runOutDate, lowStock: m.lowStock };
}

// Used by the reminder job: active medicines that are running low and haven't been alerted yet.
async function medicationsNeedingRefillAlert() {
  const rows = await sql`
    SELECT md.id FROM medications md
    JOIN members m ON m.id = md.member_id JOIN families f ON f.id = m.family_id
    WHERE md.status = 'active' AND NOT md.refill_alert_sent
      AND (md.end_date IS NULL OR md.end_date >= (now() AT TIME ZONE f.time_zone)::date)
      AND floor(md.stock_qty / (md.dose_amount * cardinality(md.times))) <= ${LOW_STOCK_DAYS}`;
  const result = [];
  for (const r of rows) {
    const [row] = await fetchMedications({ id: r.id });
    const member = await sql`SELECT full_name FROM members WHERE id = ${row.member_id}`;
    result.push({ ...toJson(row), memberName: member[0].full_name });
  }
  return result;
}

async function markRefillAlertSent(medicationId) {
  await sql`UPDATE medications SET refill_alert_sent = true WHERE id = ${medicationId}`;
}

module.exports = {
  searchMedicines, listForMember, getMedication, createMedication, updateMedication, stopMedication, addRefill,
  getActiveSchedules, deductStockForDoseQuery, stockStatus, medicationsNeedingRefillAlert, markRefillAlertSent, toJson
};
