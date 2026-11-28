// Reminder & Adherence service (owner: Yazeed Aly)
//
// Business logic:
//   - builds each day's checklist from the active schedules of the Medication service
//   - a dose can be confirmed from 60 minutes before its time until 2 hours after
//   - a dose nobody confirms within 2 hours becomes "missed" automatically
//   - marking a dose "taken" lowers the medicine stock in the SAME transaction
//   - emails a reminder ~10 minutes before each dose, and a refill alert when stock is low
//   - adherence % = taken / (taken + skipped + missed) over the last 7 or 30 days
const { sql } = require('../db');
const { HttpError } = require('../utils/errors');
const family = require('./familyService');
const medications = require('./medicationService');
const emailService = require('./emailService');
const { audit } = require('../middleware/security');

const EARLY_MINUTES = 60;   // may confirm up to 60 min before
const GRACE_MINUTES = 120;  // ...and up to 2 hours after; then it is "missed"
const REMIND_AHEAD_MINUTES = 15;

function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function localToday(timeZone) {
  const rows = await sql`SELECT to_char((now() AT TIME ZONE ${timeZone})::date, 'YYYY-MM-DD') AS today`;
  return rows[0].today;
}

// ---------- building the checklist ----------

// Creates one dose_logs row per (medicine, time) for that local date. Running it twice is safe:
// UNIQUE (medication_id, scheduled_at) + ON CONFLICT DO NOTHING means no duplicates.
// A dose more than 2 hours before the medicine was added is not created (it never existed).
async function generateDoses(familyId, timeZone, localDate) {
  const schedules = await medications.getActiveSchedules(familyId, localDate); // <- Medication service
  const medIds = [], memberIds = [], times = [];
  for (const s of schedules) {
    for (const t of s.times) { medIds.push(s.medicationId); memberIds.push(s.memberId); times.push(t); }
  }
  if (!medIds.length) return 0;
  const rows = await sql`
    INSERT INTO dose_logs (medication_id, member_id, scheduled_at)
    SELECT x.med, x.member, (${localDate}::date + x.t::time) AT TIME ZONE ${timeZone}
    FROM unnest(${medIds}::int[], ${memberIds}::int[], ${times}::text[]) AS x(med, member, t)
    JOIN medications md ON md.id = x.med
    WHERE (${localDate}::date + x.t::time) AT TIME ZONE ${timeZone} >= md.created_at - make_interval(mins => ${GRACE_MINUTES})
    ON CONFLICT (medication_id, scheduled_at) DO NOTHING
    RETURNING id`;
  return rows.length;
}

// Pending doses more than 2 hours old become "missed". Returns how many changed.
async function markMissedDoses(familyId = null) {
  const rows = await sql`
    UPDATE dose_logs d SET status = 'missed'
    FROM members m
    WHERE m.id = d.member_id AND d.status = 'pending'
      AND d.scheduled_at < now() - make_interval(mins => ${GRACE_MINUTES})
      AND (${familyId}::int IS NULL OR m.family_id = ${familyId}::int)
    RETURNING d.id`;
  return rows.length;
}

// Called by the Medication service when a schedule changes or a medicine is stopped.
async function removeFutureDoses(medicationId) {
  await sql`DELETE FROM dose_logs WHERE medication_id = ${medicationId} AND status = 'pending' AND scheduled_at > now()`;
}

function doseJson(d) {
  const now = Date.now();
  const at = new Date(d.scheduled_at).getTime();
  return {
    id: d.id,
    scheduledAt: d.scheduled_at,
    time: d.local_time,
    status: d.status,
    confirmedAt: d.confirmed_at,
    confirmedBy: d.confirmed_by_name,
    canConfirmNow: d.status === 'pending' && now >= at - EARLY_MINUTES * 60000 && now <= at + GRACE_MINUTES * 60000,
    medication: { id: d.medication_id, name: d.medication_name, doseAmount: d.dose_amount, unit: d.unit }
  };
}

// Function 1: the daily checklist for the whole family (only members this user may see).
async function checklist(membership, dateParam) {
  family.requireFamily(membership);
  const today = await localToday(membership.timeZone);
  const date = dateParam || today; // the controller has already checked the date format
  // Build rows for today and up to a week ahead; past days are only shown as recorded.
  if (date >= today && date <= addDays(today, 7)) await generateDoses(membership.familyId, membership.timeZone, date);
  await markMissedDoses(membership.familyId);

  const ids = family.visibleMemberIds(membership);
  const rows = await sql`
    SELECT d.id, d.scheduled_at, d.status, d.confirmed_at, d.medication_id, d.member_id,
      to_char(d.scheduled_at AT TIME ZONE ${membership.timeZone}, 'HH24:MI') AS local_time,
      md.name AS medication_name, md.dose_amount::float8 AS dose_amount, md.unit,
      m.full_name AS member_name, u.display_name AS confirmed_by_name
    FROM dose_logs d
    JOIN medications md ON md.id = d.medication_id
    JOIN members m ON m.id = d.member_id
    LEFT JOIN users u ON u.id = d.confirmed_by
    WHERE m.family_id = ${membership.familyId}
      AND (d.scheduled_at AT TIME ZONE ${membership.timeZone})::date = ${date}::date
      AND (${ids}::int[] IS NULL OR m.id = ANY(${ids}::int[]))
    ORDER BY d.scheduled_at, m.full_name, md.name`;

  const byMember = new Map();
  const summary = { total: rows.length, taken: 0, skipped: 0, missed: 0, pending: 0 };
  for (const d of rows) {
    summary[d.status] += 1;
    if (!byMember.has(d.member_id)) byMember.set(d.member_id, { memberId: d.member_id, memberName: d.member_name, doses: [] });
    byMember.get(d.member_id).doses.push(doseJson(d));
  }
  return { date, today, timeZone: membership.timeZone, summary, members: [...byMember.values()] };
}

// Function 2: mark a dose as taken or skipped.
async function markDose(membership, user, doseId, status) {
  family.requireFamily(membership);
  const rows = await sql`
    SELECT d.*, m.family_id FROM dose_logs d JOIN members m ON m.id = d.member_id WHERE d.id = ${doseId}`;
  if (!rows.length || rows[0].family_id !== membership.familyId) throw new HttpError(404, 'DOSE_NOT_FOUND', 'Dose not found.');
  const dose = rows[0];
  await family.canAccessMember(membership, dose.member_id); // <- Family service access check

  if (dose.status !== 'pending') throw new HttpError(409, 'DOSE_ALREADY_RECORDED', `This dose is already marked as ${dose.status}.`);
  const at = new Date(dose.scheduled_at).getTime();
  if (Date.now() < at - EARLY_MINUTES * 60000) {
    throw new HttpError(409, 'DOSE_NOT_DUE', `This dose can be confirmed from ${EARLY_MINUTES} minutes before its time.`);
  }
  if (Date.now() > at + GRACE_MINUTES * 60000) {
    throw new HttpError(409, 'DOSE_WINDOW_CLOSED', 'More than 2 hours have passed, so this dose counts as missed.');
  }

  // One transaction: update the dose AND lower the stock (Medication service query), or neither.
  // "status = 'pending'" means that if two people tap at the same moment, only one update wins.
  const [updated] = await sql.transaction([
    sql`UPDATE dose_logs SET status = ${status}, confirmed_at = now(), confirmed_by = ${user.id}
        WHERE id = ${doseId} AND status = 'pending' RETURNING id`,
    medications.deductStockForDoseQuery(doseId)
  ]);
  if (!updated.length) throw new HttpError(409, 'DOSE_ALREADY_RECORDED', 'This dose was just recorded by someone else.');

  audit('DOSE_RECORDED', { familyId: membership.familyId, doseId, status, userId: user.id });
  const stock = await medications.stockStatus(dose.medication_id);
  return { id: doseId, status, confirmedAt: new Date().toISOString(), confirmedBy: user.displayName, stock };
}

// Function 3: adherence history for one member over the last 7 or 30 days.
async function adherence(membership, memberId, days) {
  const member = await family.canAccessMember(membership, memberId);
  await markMissedDoses(membership.familyId);
  const today = await localToday(membership.timeZone);
  const from = addDays(today, -(days - 1));

  const perDay = await sql`
    SELECT to_char((d.scheduled_at AT TIME ZONE ${membership.timeZone})::date, 'YYYY-MM-DD') AS day,
      count(*) FILTER (WHERE d.status = 'taken')::int AS taken,
      count(*) FILTER (WHERE d.status = 'skipped')::int AS skipped,
      count(*) FILTER (WHERE d.status = 'missed')::int AS missed,
      count(*) FILTER (WHERE d.status = 'pending')::int AS pending
    FROM dose_logs d
    WHERE d.member_id = ${memberId} AND d.scheduled_at <= now()
      AND (d.scheduled_at AT TIME ZONE ${membership.timeZone})::date BETWEEN ${from}::date AND ${today}::date
    GROUP BY 1 ORDER BY 1`;
  const missedList = await sql`
    SELECT d.id, d.scheduled_at, md.name, to_char(d.scheduled_at AT TIME ZONE ${membership.timeZone}, 'YYYY-MM-DD HH24:MI') AS local
    FROM dose_logs d JOIN medications md ON md.id = d.medication_id
    WHERE d.member_id = ${memberId} AND d.status = 'missed'
      AND (d.scheduled_at AT TIME ZONE ${membership.timeZone})::date BETWEEN ${from}::date AND ${today}::date
    ORDER BY d.scheduled_at DESC LIMIT 20`;

  const totals = perDay.reduce((t, d) => ({
    taken: t.taken + d.taken, skipped: t.skipped + d.skipped, missed: t.missed + d.missed, pending: t.pending + d.pending
  }), { taken: 0, skipped: 0, missed: 0, pending: 0 });
  const decided = totals.taken + totals.skipped + totals.missed;
  const byDay = new Map(perDay.map((d) => [d.day, d]));
  const series = [];
  for (let i = 0; i < days; i += 1) {
    const day = addDays(from, i);
    const d = byDay.get(day) || { taken: 0, skipped: 0, missed: 0, pending: 0 };
    series.push({ date: day, taken: d.taken, skipped: d.skipped, missed: d.missed, pending: d.pending });
  }
  return {
    memberId, memberName: member.full_name, days, from, to: today,
    totals, adherencePercent: decided ? Math.round((totals.taken / decided) * 100) : null,
    series,
    missed: missedList.map((m) => ({ doseId: m.id, medication: m.name, scheduledAt: m.scheduled_at, localTime: m.local }))
  };
}

// ---------- the scheduled job (called by the Cloudflare cron Worker every 5 minutes) ----------

async function sendDueReminders() {
  const due = await sql`
    SELECT d.id, d.member_id, md.name, md.dose_amount::float8 AS dose_amount, md.unit, m.full_name, f.time_zone,
      to_char(d.scheduled_at AT TIME ZONE f.time_zone, 'HH24:MI') AS local_time
    FROM dose_logs d
    JOIN medications md ON md.id = d.medication_id JOIN members m ON m.id = d.member_id JOIN families f ON f.id = m.family_id
    WHERE d.status = 'pending' AND d.scheduled_at BETWEEN now() - interval '5 minutes'
      AND now() + make_interval(mins => ${REMIND_AHEAD_MINUTES})`;
  let created = 0;
  for (const d of due) {
    for (const r of await family.recipientsForMember(d.member_id)) { // <- Family service
      const sent = await emailService.sendOnce({
        type: 'dose',
        to: r.email,
        doseLogId: d.id,
        dedupeKey: `dose:${d.id}:${r.email}`,
        subject: `Reminder: ${d.full_name} - ${d.name} at ${d.local_time}`,
        body: `Hi ${r.display_name},\n\nIt's almost time for ${d.full_name}'s dose:\n` +
          `${d.name}, ${d.dose_amount} ${d.unit} at ${d.local_time}.\n\nOpen FamilyDose to tick it off once it's taken.`
      });
      if (sent) created += 1;
    }
  }
  return { dueDoses: due.length, emailsSent: created };
}

async function sendRefillAlerts() {
  const low = await medications.medicationsNeedingRefillAlert(); // <- Medication service
  let sent = 0;
  for (const med of low) {
    const lastRefill = await sql`SELECT coalesce(max(id), 0) AS id FROM refills WHERE medication_id = ${med.id}`;
    for (const r of await family.recipientsForMember(med.memberId)) {
      if (await emailService.sendOnce({
        type: 'refill',
        to: r.email,
        medicationId: med.id,
        dedupeKey: `refill:${med.id}:${lastRefill[0].id}:${r.email}`,
        subject: `Refill soon: ${med.name} for ${med.memberName}`,
        body: `Hi ${r.display_name},\n\n${med.memberName}'s ${med.name} has ${med.stockQty} ${med.unit}(s) left, ` +
          `which lasts about ${med.daysLeft} day(s) (until ${med.runOutDate}).\n\n` +
          'Please refill it soon, then record the refill in FamilyDose.'
      })) sent += 1;
    }
    await medications.markRefillAlertSent(med.id);
  }
  return { lowStockMedicines: low.length, emailsSent: sent };
}

// job: "generate" | "missed" | "reminders" | "all"
async function runJob(job) {
  const result = { job, ranAt: new Date().toISOString() };
  if (job === 'generate' || job === 'all') {
    const families = await sql`SELECT id, time_zone FROM families`;
    let created = 0;
    for (const f of families) {
      const today = await localToday(f.time_zone);
      created += await generateDoses(f.id, f.time_zone, today);
      created += await generateDoses(f.id, f.time_zone, addDays(today, 1));
    }
    result.dosesCreated = created;
  }
  if (job === 'missed' || job === 'all') result.markedMissed = await markMissedDoses();
  if (job === 'reminders' || job === 'all') {
    result.reminders = await sendDueReminders();
    result.refillAlerts = await sendRefillAlerts();
    result.retries = await emailService.retryFailed();
  }
  audit('JOB_RUN', result);
  return result;
}

module.exports = { checklist, markDose, adherence, runJob, generateDoses, markMissedDoses, removeFutureDoses };
