# FamilyDose API reference

Base URL: `https://YOUR-API-PROJECT.vercel.app/api` (locally `http://localhost:3000/api`).
All bodies are JSON (`Content-Type: application/json`, max 20 KB). Protected routes need
`Authorization: Bearer <token>` (from register or login).

Every error looks like: `{ "error": { "code": "VALIDATION_ERROR", "message": "Dose time must be in HH:MM format." } }`

Common errors on every protected route: **401** UNAUTHORIZED (no/expired token), **403** NO_FAMILY (no family yet),
**415** UNSUPPORTED_MEDIA_TYPE (body not JSON), **429** RATE_LIMITED, **500** INTERNAL_ERROR.

## Shared: authentication (lead: Yaseen Ahmed)

| Method | Endpoint | Sends | Validates | Success | Errors |
|---|---|---|---|---|---|
| POST | /auth/register | email, password, displayName, turnstileToken? | valid email; password 8-72 chars; name 2-60; bot check if enabled | 201 { user, token } | 400, 403 BOT_CHECK_FAILED, 409 EMAIL_TAKEN, 429 |
| POST | /auth/login | email, password, turnstileToken? | valid email; password present | 200 { user, token } | 400, 401, 403, 429 |
| POST | /auth/logout | (token) | session exists | 204 | 401 |
| GET | /auth/me | (token) | session valid | 200 { user, membership } | 401 |
| PATCH | /auth/me | displayName?, remindersEnabled? | name 2-60; boolean | 200 { user } | 400, 401 |

## Family & Member service (owner: Yaseen Ahmed)

| Method | Endpoint | Sends | Validates | Success | Errors | Roles |
|---|---|---|---|---|---|---|
| POST | /families | name, timeZone, includeMe?, myRelation? | name 2-60; IANA time zone; not already in a family | 201 { id, name, timeZone, role, myMemberId } | 400, 409 ALREADY_IN_FAMILY | any signed-in user |
| GET | /families/{id}/overview?search= | search? (part of a name) | id is your family; search max 80 chars | 200 { family, role, search, members[] with activeMedications and today {taken,total} } (only names containing the search) | 400, 403, 404 | all (filtered by access) |
| POST | /families/{id}/members | fullName, relation?, dateOfBirth? | name 2-80; real date YYYY-MM-DD; max 10 members | 201 member | 400, 403, 409 FAMILY_FULL | admin |
| PUT | /members/{id} | fullName, relation?, dateOfBirth? | as above; member in your family | 200 member | 400, 403, 404 | admin |
| DELETE | /members/{id} | - | member in your family | 204 (medicines and doses deleted too) | 403, 404 | admin |
| POST | /families/{id}/invites | email, role (caregiver/member), memberId? | email valid; role allowed; memberId required for role member and has no login | 201 { code, expiresAt, emailed } | 400, 403, 409 ALREADY_IN_FAMILY / MEMBER_HAS_LOGIN / FAMILY_FULL (max 6 logins incl. waiting invites) | admin |
| POST | /invites/accept | code | code exists, unused, not expired, sent to your email; you have no family | 200 { membership } | 400, 403, 404, 409, 410 | any signed-in user |
| GET | /families/{id}/people | - | id is your family | 200 { people[], pendingInvites[] } | 403 | admin |
| PUT | /families/{id}/caregivers/{userId}/access | memberIds (list, or null = all) | every id belongs to your family; user is a caregiver | 200 { userId, allowedMemberIds } | 400, 403, 404 | admin |

## Medication & Refill service (owner: Ahmed Yasser)

| Method | Endpoint | Sends | Validates | Success | Errors | Roles |
|---|---|---|---|---|---|---|
| GET | /medicines/search?q= | q | 2-50 characters | 200 { results[] (name, genericName, openfdaId, purpose) } | 400, 502 EXTERNAL_API_UNAVAILABLE | all |
| GET | /members/{id}/medications | - | access to the member | 200 medicines[] with stockQty, daysLeft, runOutDate, lowStock | 403, 404 | all |
| POST | /members/{id}/medications | name, openfdaId?, doseAmount, unit, times[], startDate?, durationDays?, stockQty? | name 2-100; dose >0 and <=1000; unit from list; 1-6 unique HH:MM times; real date; duration 1-365 or empty; stock 0-10000 | 201 medicine | 400, 403, 404 | admin, caregiver |
| GET | /medications/{id} | - | access | 200 medicine + refills[] | 403, 404 | all |
| PUT | /medications/{id} | same as POST (no stock) | as POST; not stopped | 200 medicine (future doses rebuilt) | 400, 403, 404, 409 MEDICATION_STOPPED | admin, caregiver |
| PATCH | /medications/{id}/stop | - | not already stopped | 200 medicine (future doses removed) | 403, 404, 409 | admin, caregiver |
| POST | /medications/{id}/refills | quantity | >0 and <=5000; not stopped | 201 { refill, medication } (stock up, alert re-armed) | 400, 403, 404, 409 | admin, caregiver |

## Reminder & Adherence service (owner: Yazeed Aly)

| Method | Endpoint | Sends | Validates | Success | Errors | Roles |
|---|---|---|---|---|---|---|
| GET | /families/{id}/checklist?date= | date? (default today in family time zone) | real date; your family | 200 { date, today, timeZone, summary, members[].doses[] } | 400, 403, 404 | all (filtered) |
| PATCH | /doses/{id} | status (taken/skipped) | status allowed; access; dose pending; inside the -60 min / +2 h window | 200 { id, status, confirmedBy, stock } (stock lowered in the same transaction) | 400, 403, 404, 409 DOSE_ALREADY_RECORDED / DOSE_NOT_DUE / DOSE_WINDOW_CLOSED | all with access |
| GET | /members/{id}/adherence?days= | days (7 or 30) | days allowed; access | 200 { adherencePercent, totals, series[], missed[] } | 400, 403, 404 | all with access |
| POST | /internal/jobs/{job} | header x-job-key | key matches JOB_KEY; job is all/generate/missed/reminders | 202 summary | 401, 404 | Cloudflare Worker only |

## Platform

| Method | Endpoint | Success |
|---|---|---|
| GET | /health | 200 { status: "ok", environment, runtime } |
| GET | /health?db=1 | 200 with database "ok", or 503 if the database is unreachable |

## Data model

```
users 1---* sessions
users 1---1 family_memberships *---1 families
families 1---* members 1---* medications 1---* refills
members 1---* dose_logs *---1 medications
families 1---* invites
notifications *---1 dose_logs / medications (optional)
```

| Entity | Owner service | Create | Read | Update | Delete | Search / filter |
|---|---|---|---|---|---|---|
| users, sessions | Shared auth | register, login | /auth/me, every request | /auth/me | logout | by email, by token hash |
| families, family_memberships | Family | POST /families, accept invite | overview, people | caregiver access | (cascade) | by user |
| members | Family | POST members | overview | PUT member | DELETE member (cascade) | search by name (`?search=`), by family, by visible ids |
| invites | Family | POST invites | people (pending) | accept (used_at) | (cascade) | by code hash |
| medications | Medication | POST medications | list, get | PUT, stop, refill, dose taken | (cascade) | by member, active on a date, low stock |
| refills | Medication | POST refills | get medication | - | (cascade) | by medication |
| dose_logs | Adherence | checklist / job (generate) | checklist, adherence | PATCH dose, job (missed) | future doses on schedule change | by family + local date, by member + period, by status |
| notifications | Adherence (emails) | job, invites | job (retry) | sent/failed | (cascade) | by dedupe key, failed |
