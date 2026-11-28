// Family & Member Management service (owner: Yaseen Ahmed)
//
// Business logic:
//   - one family per user, with a time zone used for all dose times
//   - roles: admin (sets everything up), caregiver (helps), member (tracks their own medicines)
//   - one-time invite codes that expire after 48 hours and are tied to an email address
//   - canAccessMember(): the access check the Medication and Adherence services call
//     before they read or change anyone's data
const crypto = require('crypto');
const { sql } = require('../db');
const { HttpError } = require('../utils/errors');
const { sha256 } = require('./authService');
const emailService = require('./emailService');
const { audit } = require('../middleware/security');

const INVITE_HOURS = 48;
const MAX_LOGINS = 6; // people with their own login per family (members and invites still waiting count too)

// A DATE column can come back as a JS Date; turn it back into "YYYY-MM-DD".
function dateOnly(value) {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function memberJson(m) {
  return {
    id: m.id,
    familyId: m.family_id,
    fullName: m.full_name,
    dateOfBirth: dateOnly(m.date_of_birth),
    relation: m.relation,
    hasLogin: Boolean(m.user_id),
    isMe: m.is_me === undefined ? undefined : Boolean(m.is_me)
  };
}

// ---------- membership and access (used by every service) ----------

async function getMembership(userId) {
  const rows = await sql`
    SELECT fm.family_id, fm.role, fm.allowed_member_ids, f.name, f.time_zone,
           (SELECT id FROM members WHERE user_id = ${userId}) AS own_member_id
    FROM family_memberships fm JOIN families f ON f.id = fm.family_id
    WHERE fm.user_id = ${userId}`;
  if (!rows.length) return null;
  const r = rows[0];
  return {
    familyId: r.family_id,
    familyName: r.name,
    timeZone: r.time_zone,
    role: r.role,
    allowedMemberIds: r.allowed_member_ids,
    ownMemberId: r.own_member_id
  };
}

// Throws 403 unless the user belongs to this family (and has one of the roles, if given).
function requireFamily(membership, familyId, roles) {
  if (!membership) throw new HttpError(403, 'NO_FAMILY', 'Create or join a family first.');
  if (familyId !== undefined && membership.familyId !== familyId) throw new HttpError(403, 'FORBIDDEN', 'This is not your family.');
  if (roles && !roles.includes(membership.role)) throw new HttpError(403, 'FORBIDDEN', `Only a family ${roles.join(' or ')} can do this.`);
  return membership;
}

// null = every member of the family; otherwise the list of member ids this user may see.
function visibleMemberIds(membership) {
  if (membership.role === 'admin') return null;
  if (membership.role === 'caregiver') return membership.allowedMemberIds; // null = all
  return membership.ownMemberId ? [membership.ownMemberId] : [];
}

function canSeeMember(membership, memberId) {
  const ids = visibleMemberIds(membership);
  return ids === null || ids.includes(memberId);
}

// The access check other services call. Answers 404 for members of other families
// (we don't reveal that they exist) and 403 for members of your family you can't manage.
async function canAccessMember(membership, memberId, { write = false } = {}) {
  requireFamily(membership);
  const rows = await sql`SELECT * FROM members WHERE id = ${memberId} AND family_id = ${membership.familyId}`;
  if (!rows.length) throw new HttpError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
  if (!canSeeMember(membership, memberId)) throw new HttpError(403, 'FORBIDDEN', 'You do not have access to this member.');
  if (write && membership.role === 'member') throw new HttpError(403, 'FORBIDDEN', 'Only the family admin or a caregiver can change medicines.');
  return rows[0];
}

// ---------- families ----------

// The controller has already checked the input; like the lab services we trim text before saving it.
const clean = (text) => (typeof text === 'string' && text.trim() ? text.trim() : null);

async function createFamily(user, { name, timeZone, includeMe, myRelation }) {
  name = clean(name);
  myRelation = clean(myRelation);
  if (await getMembership(user.id)) throw new HttpError(409, 'ALREADY_IN_FAMILY', 'You already belong to a family.');
  // One statement = one transaction: the family, the admin membership and (optionally) the
  // admin's own member profile are created together, or not at all.
  const rows = await sql`
    WITH f AS (
      INSERT INTO families (name, time_zone, created_by) VALUES (${name}, ${timeZone}, ${user.id}) RETURNING *
    ), m AS (
      INSERT INTO family_memberships (family_id, user_id, role) SELECT id, ${user.id}, 'admin' FROM f RETURNING id
    ), me AS (
      INSERT INTO members (family_id, user_id, full_name, relation)
      SELECT id, ${user.id}, ${user.displayName}, ${myRelation} FROM f WHERE ${includeMe}::boolean
      RETURNING id
    )
    SELECT f.*, (SELECT id FROM me) AS my_member_id FROM f`;
  audit('FAMILY_CREATED', { familyId: rows[0].id, userId: user.id });
  return { id: rows[0].id, name: rows[0].name, timeZone: rows[0].time_zone, role: 'admin', myMemberId: rows[0].my_member_id };
}

// Family overview: each visible member with active medicines and today's progress (e.g. 3 of 4 taken).
// "Today" is worked out in the family's own time zone.
// search: optional text; only members whose name contains it are returned (search by name).
async function overview(membership, search = null) {
  search = clean(search);
  const ids = visibleMemberIds(membership);
  const pattern = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null; // escape LIKE wildcards
  const rows = await sql`
    SELECT m.*, COALESCE(m.id = ${membership.ownMemberId}::int, false) AS is_me,
      (SELECT count(*)::int FROM medications md WHERE md.member_id = m.id AND md.status = 'active') AS active_medications,
      (SELECT count(*)::int FROM dose_logs d WHERE d.member_id = m.id
         AND (d.scheduled_at AT TIME ZONE ${membership.timeZone})::date = (now() AT TIME ZONE ${membership.timeZone})::date) AS doses_today,
      (SELECT count(*)::int FROM dose_logs d WHERE d.member_id = m.id AND d.status = 'taken'
         AND (d.scheduled_at AT TIME ZONE ${membership.timeZone})::date = (now() AT TIME ZONE ${membership.timeZone})::date) AS taken_today
    FROM members m
    WHERE m.family_id = ${membership.familyId}
      AND (${ids}::int[] IS NULL OR m.id = ANY(${ids}::int[]))
      AND (${pattern}::text IS NULL OR m.full_name ILIKE ${pattern}::text)
    ORDER BY m.id`;
  return {
    search,
    family: { id: membership.familyId, name: membership.familyName, timeZone: membership.timeZone },
    role: membership.role,
    members: rows.map((m) => ({
      ...memberJson(m),
      activeMedications: m.active_medications,
      today: { taken: m.taken_today, total: m.doses_today }
    }))
  };
}

// ---------- members ----------

async function addMember(membership, { fullName, dateOfBirth, relation }) {
  requireFamily(membership, undefined, ['admin']);
  fullName = clean(fullName);
  relation = clean(relation);
  dateOfBirth = dateOfBirth || null;
  const count = await sql`SELECT count(*)::int AS n FROM members WHERE family_id = ${membership.familyId}`;
  if (count[0].n >= 10) throw new HttpError(409, 'FAMILY_FULL', 'A family can have up to 10 member profiles.');
  const rows = await sql`
    INSERT INTO members (family_id, full_name, date_of_birth, relation)
    VALUES (${membership.familyId}, ${fullName}, ${dateOfBirth}, ${relation})
    RETURNING *`;
  audit('MEMBER_ADDED', { familyId: membership.familyId, memberId: rows[0].id });
  return memberJson(rows[0]);
}

async function updateMember(membership, memberId, { fullName, dateOfBirth, relation }) {
  requireFamily(membership, undefined, ['admin']);
  fullName = clean(fullName);
  relation = clean(relation);
  dateOfBirth = dateOfBirth || null;
  await canAccessMember(membership, memberId);
  const rows = await sql`
    UPDATE members SET full_name = ${fullName}, date_of_birth = ${dateOfBirth}, relation = ${relation}
    WHERE id = ${memberId} AND family_id = ${membership.familyId}
    RETURNING *`;
  return memberJson(rows[0]);
}

// Deleting a member also deletes their medicines and dose history (ON DELETE CASCADE in schema.sql).
async function deleteMember(membership, memberId) {
  requireFamily(membership, undefined, ['admin']);
  await canAccessMember(membership, memberId);
  await sql`DELETE FROM members WHERE id = ${memberId} AND family_id = ${membership.familyId}`;
  audit('MEMBER_DELETED', { familyId: membership.familyId, memberId });
}

// ---------- invitations and caregiver access ----------

function newInviteCode() {
  // 8 characters without look-alikes (no 0/O or 1/I), e.g. FD-7K2Q-9XMW
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `FD-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

async function createInvite(membership, user, { email, role, memberId }) {
  requireFamily(membership, undefined, ['admin']);
  email = email.trim().toLowerCase();
  if (email === user.email) throw new HttpError(400, 'VALIDATION_ERROR', 'You cannot invite yourself.');
  const alreadyIn = await sql`
    SELECT 1 FROM users u JOIN family_memberships fm ON fm.user_id = u.id WHERE u.email = ${email}`;
  if (alreadyIn.length) throw new HttpError(409, 'ALREADY_IN_FAMILY', 'This person already belongs to a family.');
  const seats = await sql`
    SELECT (SELECT count(*) FROM family_memberships WHERE family_id = ${membership.familyId})
         + (SELECT count(*) FROM invites WHERE family_id = ${membership.familyId} AND used_at IS NULL AND expires_at > now()) AS used`;
  if (Number(seats[0].used) >= MAX_LOGINS) {
    throw new HttpError(409, 'FAMILY_FULL', `A family can have up to ${MAX_LOGINS} people with their own login (including invites still waiting).`);
  }

  if (role === 'member') {
    if (!memberId) throw new HttpError(400, 'VALIDATION_ERROR', 'Choose which member profile belongs to this person.');
    const member = await canAccessMember(membership, memberId);
    if (member.user_id) throw new HttpError(409, 'MEMBER_HAS_LOGIN', 'This member already has their own login.');
  }

  const code = newInviteCode();
  const rows = await sql`
    INSERT INTO invites (family_id, email, code_hash, role, member_id, created_by, expires_at)
    VALUES (${membership.familyId}, ${email}, ${sha256(code)}, ${role}, ${role === 'member' ? memberId : null},
            ${user.id}, now() + make_interval(hours => ${INVITE_HOURS}))
    RETURNING id, expires_at`;

  const emailed = await emailService.sendOnce({
    type: 'invite',
    to: email,
    dedupeKey: `invite:${rows[0].id}`,
    subject: `${user.displayName} invited you to ${membership.familyName} on FamilyDose`,
    body: `${user.displayName} invited you to help manage medicines for ${membership.familyName}.\n\n` +
      `1. Open FamilyDose and create an account with this email (${email}).\n` +
      `2. Choose "Join with an invite code" and enter: ${code}\n\nThe code expires in ${INVITE_HOURS} hours.`
  });
  audit('INVITE_CREATED', { familyId: membership.familyId, inviteId: rows[0].id, role });
  // The code is shown once to the admin so they can also share it by WhatsApp. Only its hash is stored.
  return { id: rows[0].id, email, role, code, expiresAt: rows[0].expires_at, emailed };
}

async function acceptInvite(user, code) {
  code = code.trim().toUpperCase();
  if (await getMembership(user.id)) throw new HttpError(409, 'ALREADY_IN_FAMILY', 'You already belong to a family.');
  const rows = await sql`SELECT * FROM invites WHERE code_hash = ${sha256(code)}`;
  if (!rows.length) throw new HttpError(404, 'INVITE_NOT_FOUND', 'This invite code does not exist.');
  const invite = rows[0];
  if (invite.used_at) throw new HttpError(410, 'INVITE_USED', 'This invite code has already been used.');
  if (new Date(invite.expires_at) < new Date()) throw new HttpError(410, 'INVITE_EXPIRED', 'This invite code has expired.');
  if (invite.email !== user.email) throw new HttpError(403, 'FORBIDDEN', 'This invite was sent to a different email address.');

  // Mark the code as used and add the membership in one statement. "used_at IS NULL" makes sure
  // two people using the same code at the same moment can't both succeed.
  const joined = await sql`
    WITH used AS (
      UPDATE invites SET used_at = now() WHERE id = ${invite.id} AND used_at IS NULL RETURNING *
    ), fm AS (
      INSERT INTO family_memberships (family_id, user_id, role)
      SELECT family_id, ${user.id}, role FROM used RETURNING family_id
    ), linked AS (
      UPDATE members SET user_id = ${user.id}
      WHERE id = (SELECT member_id FROM used) AND user_id IS NULL RETURNING id
    )
    SELECT (SELECT family_id FROM fm) AS family_id`;
  if (!joined[0].family_id) throw new HttpError(410, 'INVITE_USED', 'This invite code has already been used.');
  audit('INVITE_ACCEPTED', { familyId: invite.family_id, userId: user.id, role: invite.role });
  return getMembership(user.id);
}

// Admin view of everyone with a login in the family, plus pending invites.
async function listPeople(membership) {
  requireFamily(membership, undefined, ['admin']);
  const people = await sql`
    SELECT u.id AS user_id, u.display_name, u.email, fm.role, fm.allowed_member_ids
    FROM family_memberships fm JOIN users u ON u.id = fm.user_id
    WHERE fm.family_id = ${membership.familyId} ORDER BY fm.id`;
  const invites = await sql`
    SELECT id, email, role, expires_at FROM invites
    WHERE family_id = ${membership.familyId} AND used_at IS NULL AND expires_at > now() ORDER BY id DESC`;
  return {
    people: people.map((p) => ({
      userId: p.user_id, displayName: p.display_name, email: p.email, role: p.role,
      allowedMemberIds: p.allowed_member_ids
    })),
    pendingInvites: invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expires_at }))
  };
}

// Admin chooses which members a caregiver can manage. null = all members.
async function setCaregiverAccess(membership, caregiverUserId, memberIds) {
  requireFamily(membership, undefined, ['admin']);
  if (memberIds !== null) {
    const valid = await sql`
      SELECT id FROM members WHERE family_id = ${membership.familyId} AND id = ANY(${memberIds}::int[])`;
    if (valid.length !== memberIds.length) throw new HttpError(400, 'VALIDATION_ERROR', 'Every member id must belong to your family.');
  }
  const rows = await sql`
    UPDATE family_memberships SET allowed_member_ids = ${memberIds}::int[]
    WHERE family_id = ${membership.familyId} AND user_id = ${caregiverUserId} AND role = 'caregiver'
    RETURNING user_id, allowed_member_ids`;
  if (!rows.length) throw new HttpError(404, 'CAREGIVER_NOT_FOUND', 'No caregiver with this id in your family.');
  audit('CAREGIVER_ACCESS_CHANGED', { familyId: membership.familyId, caregiverUserId, memberIds });
  return { userId: rows[0].user_id, allowedMemberIds: rows[0].allowed_member_ids };
}

// Who should get emails about a member: the admin, caregivers who can see that member,
// and the member themself if they have a login, only if they left reminders switched on.
// Used by the Reminder & Adherence service.
async function recipientsForMember(memberId) {
  return sql`
    SELECT DISTINCT u.email, u.display_name
    FROM members m
    JOIN family_memberships fm ON fm.family_id = m.family_id
    JOIN users u ON u.id = fm.user_id
    WHERE m.id = ${memberId} AND u.reminders_enabled
      AND (fm.role = 'admin'
        OR (fm.role = 'caregiver' AND (fm.allowed_member_ids IS NULL OR m.id = ANY(fm.allowed_member_ids)))
        OR (fm.role = 'member' AND m.user_id = u.id))`;
}

module.exports = {
  getMembership, requireFamily, visibleMemberIds, canAccessMember, createFamily, overview,
  addMember, updateMember, deleteMember, createInvite, acceptInvite, listPeople, setCaregiverAccess,
  recipientsForMember
};
