// FamilyDose API test plan: runs every test against a running API and prints a results table.
//
//   node tests/api-tests.js http://localhost:3000                 (your PC)
//   node tests/api-tests.js https://YOUR-API.vercel.app            (the deployed API)
//
// Optional settings (environment variables):
//   JOB_KEY=...                the same JOB_KEY as the API, to test the scheduled job endpoint
//   TEST_ORIGIN=https://...    your frontend URL, to test CORS (default http://localhost:8080)
//
// It creates fresh test accounts each run (emails ending in @familydose.test), so it never touches real data.
// Results are saved to tests/results.md (paste into the report) and tests/results.json.
// Needs Node 20 or newer (built-in fetch).
const fs = require('fs');
const path = require('path');

const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const JOB_KEY = process.env.JOB_KEY || '';
const ORIGIN = process.env.TEST_ORIGIN || 'http://localhost:8080';
const RUN = Date.now().toString(36);
const results = [];
const ctx = {};

async function call(method, url, { token, body, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) payload = raw;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(BASE + url, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, json, headers: res.headers };
}

// One test: id, service, scenario, expected (text), then a function that returns { pass, actual }.
async function test(id, service, scenario, expected, fn) {
  let pass = false, actual = '';
  try {
    ({ pass, actual } = await fn());
  } catch (error) {
    actual = `ERROR: ${error.message}`;
  }
  results.push({ id, service, scenario, expected, actual, result: pass ? 'PASS' : 'FAIL' });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id.padEnd(4)} ${scenario}  ->  ${actual}`);
}

const short = (r) => `${r.status}${r.json?.error ? ' ' + r.json.error.code : ''}`;
const expectStatus = (r, status, code) => ({
  pass: r.status === status && (!code || r.json?.error?.code === code),
  actual: short(r)
});

// "YYYY-MM-DD" in a time zone, shifted by some minutes
function localDate(timeZone, shiftMinutes = 0) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(Date.now() + shiftMinutes * 60000));
}

// "HH:MM" in a time zone, shifted by some minutes (used to create a dose that is due right now)
function localTime(timeZone, shiftMinutes = 0) {
  const d = new Date(Date.now() + shiftMinutes * 60000);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  return `${parts.find((p) => p.type === 'hour').value}:${parts.find((p) => p.type === 'minute').value}`;
}

async function main() {
  console.log(`FamilyDose API tests against ${BASE}\n`);
  const TZ = 'Africa/Cairo';
  const admin = { email: `admin.${RUN}@familydose.test`, password: 'Admin-pass-1', displayName: 'Mona Test' };
  const carer = { email: `carer.${RUN}@familydose.test`, password: 'Carer-pass-1', displayName: 'Omar Test' };
  const other = { email: `other.${RUN}@familydose.test`, password: 'Other-pass-1', displayName: 'Other Family' };

  // ---------------- Health ----------------
  await test('H1', 'Platform', 'Health check answers and reaches the database', '200, status ok, database ok', async () => {
    const r = await call('GET', '/api/health?db=1');
    return { pass: r.status === 200 && r.json.database === 'ok', actual: `${r.status} ${r.json?.status} db=${r.json?.database} runtime=${r.json?.runtime}` };
  });

  // ---------------- Auth (shared) ----------------
  await test('A1', 'Auth', 'Register a new account (valid data)', '201 + token', async () => {
    const r = await call('POST', '/api/auth/register', { body: admin });
    ctx.admin = r.json?.token;
    return { pass: r.status === 201 && Boolean(ctx.admin), actual: `${r.status} token=${ctx.admin ? 'yes' : 'no'}` };
  });
  await test('A2', 'Auth', 'Register again with the same email', '409 EMAIL_TAKEN',
    async () => expectStatus(await call('POST', '/api/auth/register', { body: admin }), 409, 'EMAIL_TAKEN'));
  await test('A3', 'Auth', 'Register with an email without @', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', '/api/auth/register', { body: { ...admin, email: 'mona.example.com' } }), 400, 'VALIDATION_ERROR'));
  await test('A4', 'Auth', 'Register with a 5-character password', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', '/api/auth/register', { body: { ...admin, email: `x.${RUN}@familydose.test`, password: '12345' } }), 400, 'VALIDATION_ERROR'));
  await test('A5', 'Auth', 'Sign in with a wrong password', '401 UNAUTHORIZED',
    async () => expectStatus(await call('POST', '/api/auth/login', { body: { email: admin.email, password: 'wrong-password' } }), 401, 'UNAUTHORIZED'));
  await test('A6', 'Auth', 'Sign in with the correct password', '200 + token', async () => {
    const r = await call('POST', '/api/auth/login', { body: { email: admin.email, password: admin.password } });
    if (r.json?.token) ctx.admin = r.json.token;
    return { pass: r.status === 200 && Boolean(r.json?.token), actual: `${r.status} token=${r.json?.token ? 'yes' : 'no'}` };
  });
  await test('A7', 'Auth', 'Call a protected route without a token', '401 UNAUTHORIZED',
    async () => expectStatus(await call('GET', '/api/auth/me'), 401, 'UNAUTHORIZED'));
  await test('A8', 'Auth', 'Call a protected route with a made-up token', '401 UNAUTHORIZED',
    async () => expectStatus(await call('GET', '/api/auth/me', { token: 'a'.repeat(64) }), 401, 'UNAUTHORIZED'));
  await test('A9', 'Auth', 'Send a body that is not JSON (text/plain)', '415 UNSUPPORTED_MEDIA_TYPE',
    async () => expectStatus(await call('POST', '/api/auth/login', { raw: 'hello', headers: { 'Content-Type': 'text/plain' } }), 415, 'UNSUPPORTED_MEDIA_TYPE'));
  await test('A10', 'Auth', 'Send broken JSON', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', '/api/auth/login', { raw: '{"email":', headers: { 'Content-Type': 'application/json' } }), 400, 'VALIDATION_ERROR'));

  // ---------------- Family & Member service (Yaseen Ahmed) ----------------
  await test('F1', 'Family', 'Open a family overview before creating a family', '403 NO_FAMILY',
    async () => expectStatus(await call('GET', '/api/families/1/overview', { token: ctx.admin }), 403, 'NO_FAMILY'));
  await test('F2', 'Family', 'Create a family with an invalid time zone', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', '/api/families', { token: ctx.admin, body: { name: 'Test Family', timeZone: 'Mars/Base' } }), 400, 'VALIDATION_ERROR'));
  await test('F3', 'Family', 'Create a family (and a member profile for me)', '201, role admin', async () => {
    const r = await call('POST', '/api/families', { token: ctx.admin, body: { name: 'Test Family', timeZone: TZ, includeMe: true, myRelation: 'Mother' } });
    ctx.familyId = r.json?.id; ctx.adminMemberId = r.json?.myMemberId;
    return { pass: r.status === 201 && r.json.role === 'admin' && Boolean(ctx.adminMemberId), actual: `${r.status} familyId=${ctx.familyId} role=${r.json?.role}` };
  });
  await test('F4', 'Family', 'Create a second family with the same account', '409 ALREADY_IN_FAMILY',
    async () => expectStatus(await call('POST', '/api/families', { token: ctx.admin, body: { name: 'Second', timeZone: TZ } }), 409, 'ALREADY_IN_FAMILY'));
  await test('F5', 'Family', 'Add a member profile (Grandpa)', '201 + member id', async () => {
    const r = await call('POST', `/api/families/${ctx.familyId}/members`, { token: ctx.admin, body: { fullName: 'Grandpa Ali', dateOfBirth: '1948-03-15', relation: 'Grandfather' } });
    ctx.grandpaId = r.json?.id;
    return { pass: r.status === 201 && r.json.dateOfBirth === '1948-03-15', actual: `${r.status} id=${ctx.grandpaId} dob=${r.json?.dateOfBirth}` };
  });
  await test('F6', 'Family', 'Add a member without a name', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', `/api/families/${ctx.familyId}/members`, { token: ctx.admin, body: { relation: 'Son' } }), 400, 'VALIDATION_ERROR'));
  await test('F7', 'Family', 'Add a member with an impossible date of birth (2023-02-30)', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', `/api/families/${ctx.familyId}/members`, { token: ctx.admin, body: { fullName: 'Baby', dateOfBirth: '2023-02-30' } }), 400, 'VALIDATION_ERROR'));
  await test('F8', 'Family', 'Edit a member profile', '200, new relation saved', async () => {
    const r = await call('PUT', `/api/members/${ctx.grandpaId}`, { token: ctx.admin, body: { fullName: 'Grandpa Ali', dateOfBirth: '1948-03-15', relation: 'Grandfather (dad\'s side)' } });
    return { pass: r.status === 200 && r.json.relation.includes('dad'), actual: `${r.status} relation=${r.json?.relation}` };
  });
  await test('F8b', 'Family', 'Search members by name ("grand")', '200, only Grandpa returned', async () => {
    const r = await call('GET', `/api/families/${ctx.familyId}/overview?search=grand`, { token: ctx.admin });
    return { pass: r.status === 200 && r.json.members.length === 1 && r.json.members[0].id === ctx.grandpaId, actual: `${r.status} matches=${r.json?.members?.length}` };
  });
  await test('F8c', 'Family', 'Search with a name nobody has ("zzz")', '200, empty list', async () => {
    const r = await call('GET', `/api/families/${ctx.familyId}/overview?search=zzz`, { token: ctx.admin });
    return { pass: r.status === 200 && r.json.members.length === 0, actual: `${r.status} matches=${r.json?.members?.length}` };
  });
  await test('F9', 'Family', 'Delete a member that does not exist', '404 MEMBER_NOT_FOUND',
    async () => expectStatus(await call('DELETE', '/api/members/999999', { token: ctx.admin }), 404, 'MEMBER_NOT_FOUND'));
  await test('F10', 'Family', 'Invite a caregiver by email', '201 + one-time code', async () => {
    const r = await call('POST', `/api/families/${ctx.familyId}/invites`, { token: ctx.admin, body: { email: carer.email, role: 'caregiver' } });
    ctx.inviteCode = r.json?.code;
    return { pass: r.status === 201 && /^FD-/.test(ctx.inviteCode || ''), actual: `${r.status} code=${ctx.inviteCode ? 'FD-****-****' : 'none'}` };
  });
  await test('F11', 'Family', 'Invite with role "boss" (not allowed)', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', `/api/families/${ctx.familyId}/invites`, { token: ctx.admin, body: { email: 'x@familydose.test', role: 'boss' } }), 400, 'VALIDATION_ERROR'));

  // caregiver and a user from another family
  ctx.carer = (await call('POST', '/api/auth/register', { body: carer })).json?.token;
  ctx.other = (await call('POST', '/api/auth/register', { body: other })).json?.token;

  await test('F12', 'Family', 'Accept an invite code that does not exist', '404 INVITE_NOT_FOUND',
    async () => expectStatus(await call('POST', '/api/invites/accept', { token: ctx.carer, body: { code: 'FD-AAAA-BBBB' } }), 404, 'INVITE_NOT_FOUND'));
  await test('F13', 'Family', 'Use the caregiver\'s code from a different email account', '403 FORBIDDEN',
    async () => expectStatus(await call('POST', '/api/invites/accept', { token: ctx.other, body: { code: ctx.inviteCode } }), 403, 'FORBIDDEN'));
  await test('F14', 'Family', 'Caregiver accepts the invite', '200, role caregiver', async () => {
    const r = await call('POST', '/api/invites/accept', { token: ctx.carer, body: { code: ctx.inviteCode } });
    return { pass: r.status === 200 && r.json.membership.role === 'caregiver', actual: `${r.status} role=${r.json?.membership?.role}` };
  });
  await test('F15', 'Family', 'Use the same invite code a second time', '409 or 410', async () => {
    const r = await call('POST', '/api/invites/accept', { token: ctx.carer, body: { code: ctx.inviteCode } });
    return { pass: r.status === 409 || r.status === 410, actual: short(r) };
  });
  await test('F16', 'Family', 'Caregiver tries to add a member (admin only)', '403 FORBIDDEN',
    async () => expectStatus(await call('POST', `/api/families/${ctx.familyId}/members`, { token: ctx.carer, body: { fullName: 'Hacker' } }), 403, 'FORBIDDEN'));
  await test('F17', 'Family', 'Admin limits the caregiver to Grandpa only', '200, allowedMemberIds [grandpa]', async () => {
    const people = await call('GET', `/api/families/${ctx.familyId}/people`, { token: ctx.admin });
    ctx.carerUserId = people.json?.people.find((p) => p.role === 'caregiver')?.userId;
    const r = await call('PUT', `/api/families/${ctx.familyId}/caregivers/${ctx.carerUserId}/access`, { token: ctx.admin, body: { memberIds: [ctx.grandpaId] } });
    return { pass: r.status === 200 && r.json.allowedMemberIds?.[0] === ctx.grandpaId, actual: `${r.status} allowed=${JSON.stringify(r.json?.allowedMemberIds)}` };
  });
  await test('F18', 'Family', 'Overview as caregiver only shows allowed members', '200, 1 member (Grandpa)', async () => {
    const r = await call('GET', `/api/families/${ctx.familyId}/overview`, { token: ctx.carer });
    return { pass: r.status === 200 && r.json.members.length === 1 && r.json.members[0].id === ctx.grandpaId, actual: `${r.status} members=${r.json?.members?.length}` };
  });
  await test('F18b', 'Family', 'Invite more people than the 6-login limit', '409 FAMILY_FULL on the 5th extra invite', async () => {
    let r;
    for (let i = 1; i <= 5; i += 1) {
      r = await call('POST', `/api/families/${ctx.familyId}/invites`, { token: ctx.admin, body: { email: `extra${i}.${RUN}@familydose.test`, role: 'caregiver' } });
      if (r.status !== 201) break;
    }
    return expectStatus(r, 409, 'FAMILY_FULL');
  });
  await test('F19', 'Family', 'Another family\'s user opens our family overview (changes the id in the URL)', '403 (no data returned)', async () => {
    await call('POST', '/api/families', { token: ctx.other, body: { name: 'Other Family', timeZone: TZ } });
    const r = await call('GET', `/api/families/${ctx.familyId}/overview`, { token: ctx.other });
    return { pass: r.status === 403 && !r.json?.members, actual: short(r) };
  });

  // ---------------- Medication & Refill service (Ahmed Yasser) ----------------
  await test('M1', 'Medication', 'Search openFDA for "panadol" (external API)', '200 + at least one result (or 502 if openFDA is down)', async () => {
    const r = await call('GET', '/api/medicines/search?q=panadol', { token: ctx.admin });
    return { pass: (r.status === 200 && r.json.results.length > 0) || r.status === 502, actual: `${r.status} results=${r.json?.results?.length ?? r.json?.error?.code}` };
  });
  await test('M2', 'Medication', 'Search with 1 letter', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('GET', '/api/medicines/search?q=a', { token: ctx.admin }), 400, 'VALIDATION_ERROR'));
  ctx.nowTime = localTime(TZ, 0);
  await test('M3', 'Medication', `Add a medicine for Grandpa due now (${ctx.nowTime}), 1 tablet, 10 days, stock 7`, '201, runOutDate set', async () => {
    const r = await call('POST', `/api/members/${ctx.grandpaId}/medications`, { token: ctx.admin, body: { name: 'Panadol Extra', doseAmount: 1, unit: 'tablet', times: [ctx.nowTime], durationDays: 10, stockQty: 7 } });
    ctx.medId = r.json?.id;
    return { pass: r.status === 201 && r.json.daysLeft === 7 && Boolean(r.json.runOutDate), actual: `${r.status} id=${ctx.medId} daysLeft=${r.json?.daysLeft} runOut=${r.json?.runOutDate}` };
  });
  await test('M4', 'Medication', 'Add a medicine with dose time 25:00', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', `/api/members/${ctx.grandpaId}/medications`, { token: ctx.admin, body: { name: 'Bad', doseAmount: 1, unit: 'tablet', times: ['25:00'] } }), 400, 'VALIDATION_ERROR'));
  await test('M5', 'Medication', 'Add a medicine with a negative dose', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', `/api/members/${ctx.grandpaId}/medications`, { token: ctx.admin, body: { name: 'Bad', doseAmount: -2, unit: 'tablet', times: ['08:00'] } }), 400, 'VALIDATION_ERROR'));
  await test('M6', 'Medication', 'Add a medicine with duration 0 days', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', `/api/members/${ctx.grandpaId}/medications`, { token: ctx.admin, body: { name: 'Bad', doseAmount: 1, unit: 'tablet', times: ['08:00'], durationDays: 0 } }), 400, 'VALIDATION_ERROR'));
  await test('M7', 'Medication', 'Add a medicine with 7 dose times (max 6)', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', `/api/members/${ctx.grandpaId}/medications`, { token: ctx.admin, body: { name: 'Bad', doseAmount: 1, unit: 'tablet', times: ['01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00'] } }), 400, 'VALIDATION_ERROR'));
  await test('M8', 'Medication', 'Add a medicine for a member that does not exist', '404 MEMBER_NOT_FOUND',
    async () => expectStatus(await call('POST', '/api/members/999999/medications', { token: ctx.admin, body: { name: 'Vitamin C', doseAmount: 1, unit: 'tablet', times: ['08:00'] } }), 404, 'MEMBER_NOT_FOUND'));
  await test('M9', 'Medication', 'List Grandpa\'s medicines', '200, 1 medicine', async () => {
    const r = await call('GET', `/api/members/${ctx.grandpaId}/medications`, { token: ctx.admin });
    return { pass: r.status === 200 && r.json.length === 1, actual: `${r.status} count=${r.json?.length}` };
  });
  await test('M10', 'Medication', 'Open a medicine that does not exist', '404 MEDICATION_NOT_FOUND',
    async () => expectStatus(await call('GET', '/api/medications/999999', { token: ctx.admin }), 404, 'MEDICATION_NOT_FOUND'));
  await test('M11', 'Medication', 'Record a refill of 10 tablets', '201, stock 7 -> 17', async () => {
    const r = await call('POST', `/api/medications/${ctx.medId}/refills`, { token: ctx.admin, body: { quantity: 10 } });
    return { pass: r.status === 201 && r.json.medication.stockQty === 17, actual: `${r.status} stock=${r.json?.medication?.stockQty}` };
  });
  await test('M12', 'Medication', 'Record a refill of 0 tablets', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('POST', `/api/medications/${ctx.medId}/refills`, { token: ctx.admin, body: { quantity: 0 } }), 400, 'VALIDATION_ERROR'));
  await test('M13', 'Medication', 'Caregiver (allowed for Grandpa) adds a medicine for Grandpa, due in 3 hours', '201', async () => {
    const r = await call('POST', `/api/members/${ctx.grandpaId}/medications`, { token: ctx.carer, body: { name: 'Vitamin D', doseAmount: 1, unit: 'capsule', times: [localTime(TZ, 180)], stockQty: 30 } });
    ctx.laterMedId = r.json?.id;
    return expectStatus(r, 201);
  });
  await test('M14', 'Medication', 'Caregiver opens the medicines of a member they were NOT given', '403 FORBIDDEN',
    async () => expectStatus(await call('GET', `/api/members/${ctx.adminMemberId}/medications`, { token: ctx.carer }), 403, 'FORBIDDEN'));
  await test('M15', 'Medication', 'A user from another family opens Grandpa\'s medicines', '404 MEMBER_NOT_FOUND',
    async () => expectStatus(await call('GET', `/api/members/${ctx.grandpaId}/medications`, { token: ctx.other }), 404, 'MEMBER_NOT_FOUND'));

  // ---------------- Reminder & Adherence service (Yazeed Aly) ----------------
  await test('D1', 'Adherence', 'Open today\'s checklist', '200, Grandpa\'s dose is pending and can be confirmed now', async () => {
    const r = await call('GET', `/api/families/${ctx.familyId}/checklist`, { token: ctx.admin });
    const doses = r.json?.members?.find((m) => m.memberId === ctx.grandpaId)?.doses || [];
    const due = doses.find((d) => d.medication.id === ctx.medId);
    ctx.doseId = due?.id;
    return { pass: r.status === 200 && due?.status === 'pending' && due.canConfirmNow, actual: `${r.status} doses=${doses.length} status=${due?.status} canConfirmNow=${due?.canConfirmNow}` };
  });
  await test('D2', 'Adherence', 'Open the checklist with date 2026-13-01', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('GET', `/api/families/${ctx.familyId}/checklist?date=2026-13-01`, { token: ctx.admin }), 400, 'VALIDATION_ERROR'));
  await test('D3', 'Adherence', 'Mark a dose with status "eaten" (not allowed)', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('PATCH', `/api/doses/${ctx.doseId}`, { token: ctx.admin, body: { status: 'eaten' } }), 400, 'VALIDATION_ERROR'));
  await test('D4', 'Adherence', 'Another family\'s user tries to mark Grandpa\'s dose', '404 DOSE_NOT_FOUND',
    async () => expectStatus(await call('PATCH', `/api/doses/${ctx.doseId}`, { token: ctx.other, body: { status: 'taken' } }), 404, 'DOSE_NOT_FOUND'));
  await test('D5', 'Integration', 'Caregiver marks Grandpa\'s dose as taken: stock goes down in the Medication service', '200, stock 17 -> 16', async () => {
    const r = await call('PATCH', `/api/doses/${ctx.doseId}`, { token: ctx.carer, body: { status: 'taken' } });
    return { pass: r.status === 200 && r.json.stock.stockQty === 16, actual: `${r.status} status=${r.json?.status} stock=${r.json?.stock?.stockQty}` };
  });
  await test('D6', 'Adherence', 'Mark the same dose again', '409 DOSE_ALREADY_RECORDED, stock unchanged', async () => {
    const r = await call('PATCH', `/api/doses/${ctx.doseId}`, { token: ctx.admin, body: { status: 'taken' } });
    const med = await call('GET', `/api/medications/${ctx.medId}`, { token: ctx.admin });
    return { pass: r.status === 409 && r.json.error.code === 'DOSE_ALREADY_RECORDED' && med.json.stockQty === 16, actual: `${short(r)} stock=${med.json?.stockQty}` };
  });
  await test('D7', 'Adherence', 'Mark a dose that is 3 hours away', '409 DOSE_NOT_DUE', async () => {
    // the later dose may fall on tomorrow, so open the checklist of the day it belongs to
    const day = await call('GET', `/api/families/${ctx.familyId}/checklist?date=${localDate(TZ, 180)}`, { token: ctx.admin });
    ctx.laterDoseId = day.json?.members?.flatMap((m) => m.doses).find((d) => d.medication.id === ctx.laterMedId)?.id;
    if (!ctx.laterDoseId) return { pass: false, actual: 'no later dose in checklist' };
    return expectStatus(await call('PATCH', `/api/doses/${ctx.laterDoseId}`, { token: ctx.admin, body: { status: 'taken' } }), 409, 'DOSE_NOT_DUE');
  });
  await test('D8', 'Adherence', 'Mark a dose that does not exist', '404 DOSE_NOT_FOUND',
    async () => expectStatus(await call('PATCH', '/api/doses/999999', { token: ctx.admin, body: { status: 'taken' } }), 404, 'DOSE_NOT_FOUND'));
  await test('D9', 'Adherence', 'Grandpa\'s adherence for the last 7 days', '200, 100% (1 taken, 0 missed)', async () => {
    const r = await call('GET', `/api/members/${ctx.grandpaId}/adherence?days=7`, { token: ctx.admin });
    return { pass: r.status === 200 && r.json.adherencePercent === 100 && r.json.totals.taken === 1 && r.json.series.length === 7, actual: `${r.status} ${r.json?.adherencePercent}% taken=${r.json?.totals?.taken}` };
  });
  await test('D10', 'Adherence', 'Adherence with days=10 (only 7 or 30 allowed)', '400 VALIDATION_ERROR',
    async () => expectStatus(await call('GET', `/api/members/${ctx.grandpaId}/adherence?days=10`, { token: ctx.admin }), 400, 'VALIDATION_ERROR'));
  await test('D11', 'Adherence', 'Call the scheduled job without the job key', '401 UNAUTHORIZED',
    async () => expectStatus(await call('POST', '/api/internal/jobs/all'), 401, 'UNAUTHORIZED'));
  await test('D12', 'Adherence', 'Call the scheduled job with a wrong job key', '401 UNAUTHORIZED',
    async () => expectStatus(await call('POST', '/api/internal/jobs/all', { headers: { 'x-job-key': 'guess' } }), 401, 'UNAUTHORIZED'));
  if (JOB_KEY) {
    await test('D13', 'Integration', 'Run the scheduled job with the correct key (as the Cloudflare Worker does)', '202 + summary', async () => {
      const r = await call('POST', '/api/internal/jobs/all', { headers: { 'x-job-key': JOB_KEY } });
      return { pass: r.status === 202 && r.json.job === 'all', actual: `${r.status} created=${r.json?.dosesCreated} missed=${r.json?.markedMissed} reminders=${r.json?.reminders?.dueDoses}` };
    });
  }

  // ---------------- Stop medicine, delete member (cascade) ----------------
  await test('M16', 'Medication', 'Stop a medicine', '200, status stopped', async () => {
    const r = await call('PATCH', `/api/medications/${ctx.laterMedId}/stop`, { token: ctx.admin });
    return { pass: r.status === 200 && r.json.status === 'stopped', actual: `${r.status} status=${r.json?.status}` };
  });
  await test('M17', 'Medication', 'Stop the same medicine again', '409 MEDICATION_STOPPED',
    async () => expectStatus(await call('PATCH', `/api/medications/${ctx.laterMedId}/stop`, { token: ctx.admin }), 409, 'MEDICATION_STOPPED'));

  // ---------------- Security ----------------
  await test('S1', 'Security', 'SQL injection in the medicine search: q=\' OR 1=1 --', 'No 500, no database error', async () => {
    const r = await call('GET', `/api/medicines/search?q=${encodeURIComponent("' OR 1=1 --")}`, { token: ctx.admin });
    return { pass: r.status !== 500, actual: short(r) };
  });
  await test('S2', 'Security', 'Member name with a <script> tag is stored as plain text', '201, returned exactly as typed, JSON only', async () => {
    const name = '<script>alert(1)</script> Sam';
    const r = await call('POST', `/api/families/${ctx.familyId}/members`, { token: ctx.admin, body: { fullName: name } });
    ctx.scriptMemberId = r.json?.id;
    return { pass: r.status === 201 && r.json.fullName === name && r.headers.get('content-type').includes('application/json'), actual: `${r.status} ${r.headers.get('content-type')}` };
  });
  await test('S3', 'Security', 'Security headers on API answers', 'nosniff, X-Frame-Options DENY, CSP', async () => {
    const r = await call('GET', '/api/health');
    const ok = r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('x-frame-options') === 'DENY' && Boolean(r.headers.get('content-security-policy'));
    return { pass: ok, actual: `nosniff=${r.headers.get('x-content-type-options')} frame=${r.headers.get('x-frame-options')}` };
  });
  await test('S4', 'Security', `CORS: preflight from our frontend (${ORIGIN})`, 'Access-Control-Allow-Origin = our frontend', async () => {
    const r = await call('OPTIONS', '/api/auth/me', { headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'GET' } });
    const allow = r.headers.get('access-control-allow-origin');
    return { pass: allow === ORIGIN, actual: `${r.status} allow-origin=${allow}` };
  });
  await test('S5', 'Security', 'CORS: preflight from https://evil.example', 'No Access-Control-Allow-Origin header', async () => {
    const r = await call('OPTIONS', '/api/auth/me', { headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    return { pass: !r.headers.get('access-control-allow-origin'), actual: `${r.status} allow-origin=${r.headers.get('access-control-allow-origin') || 'none'}` };
  });
  await test('M18', 'Integration', 'Delete a member: their medicines are deleted too (cascade)', '204, then 404 on their medicines', async () => {
    await call('POST', `/api/members/${ctx.scriptMemberId}/medications`, { token: ctx.admin, body: { name: 'Test', doseAmount: 1, unit: 'tablet', times: ['09:00'] } });
    const del = await call('DELETE', `/api/members/${ctx.scriptMemberId}`, { token: ctx.admin });
    const after = await call('GET', `/api/members/${ctx.scriptMemberId}/medications`, { token: ctx.admin });
    return { pass: del.status === 204 && after.status === 404, actual: `${del.status} then ${short(after)}` };
  });
  await test('A11', 'Auth', 'Sign out, then use the old token', '204, then 401', async () => {
    const tmp = (await call('POST', '/api/auth/login', { body: { email: other.email, password: other.password } })).json?.token;
    const out = await call('POST', '/api/auth/logout', { token: tmp });
    const after = await call('GET', '/api/auth/me', { token: tmp });
    return { pass: out.status === 204 && after.status === 401, actual: `${out.status} then ${short(after)}` };
  });
  // Last, because it blocks sign-in from this IP for one minute
  await test('S6', 'Security', '12 wrong sign-in attempts in a row from one IP', '429 RATE_LIMITED before the 12th', async () => {
    let last;
    for (let i = 0; i < 12; i += 1) {
      last = await call('POST', '/api/auth/login', { body: { email: admin.email, password: `wrong-${i}` } });
      if (last.status === 429) break;
    }
    return expectStatus(last, 429, 'RATE_LIMITED');
  });

  // ---------------- Report ----------------
  const passed = results.filter((r) => r.result === 'PASS').length;
  console.log(`\n${passed} passed, ${results.length - passed} failed (of ${results.length})`);
  const md = [
    `Test run against ${BASE} on ${new Date().toISOString()}`, '',
    '| ID | Service | Scenario | Expected | Actual | Result |', '|---|---|---|---|---|---|',
    ...results.map((r) => `| ${r.id} | ${r.service} | ${r.scenario.replace(/\|/g, '/')} | ${r.expected} | ${String(r.actual).replace(/\|/g, '/')} | ${r.result} |`),
    '', `**${passed} passed, ${results.length - passed} failed**`
  ].join('\n');
  fs.writeFileSync(path.join(__dirname, 'results.md'), md);
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify({ base: BASE, at: new Date().toISOString(), results }, null, 2));
  process.exitCode = passed === results.length ? 0 : 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
