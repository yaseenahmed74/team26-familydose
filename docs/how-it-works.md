# How FamilyDose works (plain-language guide for the team)

Read this before the discussion. Every member should be able to explain the whole system,
not only their own service.

## 1. The idea in one paragraph

In many families one person keeps track of everyone's medicines in their head. FamilyDose puts the
schedule in the cloud so the whole family shares it. The admin adds family members and their medicines
(dose, times, how many days, how many pills are left). Every day the app builds a **checklist** of doses.
Whoever gives a dose ticks it. If nobody ticks it within 2 hours, it becomes **missed**. Reminder emails go
out ~10 minutes before each dose, and a **refill alert** goes out when a medicine has 3 days or less left.

## 2. The three layers (and where each one runs)

```
 Browser (phone / laptop)
   |  downloads HTML, CSS, JS over HTTPS
   v
 [Presentation]  frontend/  -> Vercel (static files on Vercel's CDN)
   |  fetch() calls with JSON + "Authorization: Bearer <token>"
   v
 [Application]   backend/   -> Vercel Function (our Express app, serverless)
   |  SQL over HTTPS (@neondatabase/serverless driver)          |  HTTPS
   v                                                            v
 [Data]          Neon Postgres (managed, serverless)      openFDA API, Resend email API

 Cloudflare Worker (cron, every 5 minutes) --POST /api/internal/jobs/all (secret job key)--> backend
```

- **Presentation layer**: plain HTML/CSS/JavaScript (Labs 2 and 5). It never talks to the database.
- **Application layer**: Node.js + Express, structured as routes -> controllers -> services (Labs 3 and 4).
  Vercel runs it as **one serverless function**: it only runs when a request arrives (Lab 7's Lambda idea).
- **Data layer**: Neon Postgres, a managed database (Lab 5, Lecture 5). We never install or patch a server.
- **Cloud model**: **PaaS + serverless** on a **public cloud**. We write code; Vercel, Neon and Cloudflare
  run, scale, patch and back it up. This is the live URL anyone can open.
- **The same code on AWS (Floci)**: like Labs 7 and 8 we also deploy it on Floci, the AWS emulator: the website in
  **S3**, one **API Gateway** HTTP API, and **one Lambda function per service** (family, medications, adherence),
  plus DynamoDB, SNS, SQS, EventBridge, Secrets Manager, IAM and CloudWatch Logs. It still uses our Neon database.
  Floci runs on a laptop, so it has no public URL; that is why the Vercel copy stays the live one.
  See `docs/floci-deployment.md`.

## 3. What happens when you tap "Taken" (follow one request)

1. `frontend/js/checklist.js` sends `PATCH /api/doses/482` with `{"status":"taken"}` and the token.
2. Vercel starts (or reuses) our function. Express runs the middleware in order: request log ->
   security headers -> CORS -> rate limit -> JSON check.
3. `requireAuth` hashes the token and looks it up in the `sessions` table -> we know **who** is calling
   and their **family and role**. Bad or missing token -> **401**.
4. `adherenceController.markDose` checks the input (`taken` or `skipped`, else **400**).
5. `adherenceService.markDose`:
   - loads the dose; another family's dose -> **404** (we don't reveal it exists)
   - asks the **Family service** `canAccessMember()` -> not allowed -> **403**
   - already ticked -> **409**; too early (more than 60 min before) or too late (2 h after) -> **409**
   - runs **one transaction** with two statements: mark the dose taken **and** the Medication service's
     `deductStockForDoseQuery()` lowers the stock. Both succeed or neither (no "taken but stock not lowered").
6. It asks the **Medication service** for the new stock and run-out date and returns **200** with them.
7. The page shows "Taken. 6 left, enough for 3 days" and refreshes the checklist.

## 4. How the three services depend on each other (not just CRUD)

| Calls | Function | Why |
|---|---|---|
| Medication -> Family | `canAccessMember(membership, memberId, {write})` | Only people allowed for that member can see or change their medicines |
| Adherence -> Family | `canAccessMember`, `visibleMemberIds`, `recipientsForMember` | Access checks, and who gets the reminder emails |
| Adherence -> Medication | `getActiveSchedules(familyId, date)` | The daily checklist is built from the active schedules |
| Adherence -> Medication | `deductStockForDoseQuery(doseId)` | Taking a dose lowers stock, in the same transaction |
| Adherence -> Medication | `stockStatus`, `medicationsNeedingRefillAlert`, `markRefillAlertSent` | Refill alerts |
| Medication -> Adherence | `removeFutureDoses(medicationId)` | When a schedule changes or a medicine is stopped, future doses are rebuilt |

## 5. The business rules (good discussion questions)

- **Dose window**: confirm from 60 minutes before until 2 hours after. After that -> missed (automatic).
- **Run-out date** = today + floor(stock / daily usage). Daily usage = dose amount x number of times a day.
  **Low stock** = 3 days or less left. The refill alert is sent once and re-armed after a refill.
- **No duplicates**: `UNIQUE (medication_id, scheduled_at)` on doses and a UNIQUE `dedupe_key` on emails, so
  running the cron job twice never creates two doses or sends two emails.
- **Time zones**: each family has a time zone (default Africa/Cairo). Times are stored as UTC timestamps
  and converted with `AT TIME ZONE` in SQL.
- **Family size**: up to 10 member profiles and 6 people with their own login (waiting invites count).
- **Roles**: admin (everything), caregiver (all members, or only the ones the admin ticks), member (only
  their own profile, read + tick doses).
- **Invites**: one-time code like `FD-7K2Q-9XMW`, valid 48 hours, works only for the invited email.
  Only a SHA-256 hash of the code is stored.

## 6. Security, layer by layer (Lecture 7, Lab 8 "a castle, not a door")

| Layer | Where | What it stops |
|---|---|---|
| Passwords hashed with scrypt + salt | `authService.js` | A database leak doesn't reveal passwords |
| Session tokens stored as SHA-256 hashes, expire after 7 days | `authService.js` | A leaked table can't be used to log in |
| Same "Email or password is incorrect" for both cases | `authService.login` | Finding out which emails have accounts |
| Rate limiting (10 login attempts/min, 300 API requests/min per IP) -> 429 | `middleware/security.js` | Password guessing, abuse |
| Input validation on every field -> 400 | `utils/validation.js` + controllers | Bad data in the database |
| Parameterised SQL (values sent separately) | every `sql\`...${value}\`` | SQL injection |
| `textContent` only in the frontend (never innerHTML) | `frontend/js/ui.js` `el()` | XSS (a name like `<script>` is shown as text) |
| CORS allows only our frontend | `app.js` | Other websites calling our API from a browser |
| Security headers (CSP, nosniff, X-Frame-Options) | `middleware/security.js`, `frontend/vercel.json` | Clickjacking, script injection, MIME sniffing |
| Access checks on every member/medicine/dose | `familyService.canAccessMember` | Seeing another family's data by changing the id in the URL |
| Secret job key for the cron endpoint | `middleware/auth.js` | Anyone triggering the job |
| Secrets only in environment variables | `.env` (git-ignored), Vercel, Cloudflare | Keys leaking through GitHub |
| Audit log lines (JSON) | `audit()` -> Vercel logs | Lets us see who did what, and blocked requests |
| Optional Cloudflare Turnstile on sign-in/sign-up | `utils/turnstile.js`, `auth.js` | Bots |

## 7. Words you should be able to explain

- **Serverless function**: code that runs only when a request arrives; no server to manage (Vercel Function, AWS Lambda).
- **Cold start**: the first request after a quiet period is slower while the platform starts the function.
- **Stateless**: the function keeps nothing in memory between requests. Sessions live in the database, so any copy can answer.
- **Managed database (DBaaS)**: Neon runs Postgres for us: backups, patches and scaling are their job.
- **CDN**: copies of our frontend files served from many locations, close to the user.
- **Transaction**: several SQL statements that succeed or fail together.
- **CORS**: the browser asks the API "may this page call you?" before a cross-site request.
- **Least privilege**: give each part only the access it needs (e.g. the job key can only run the job).

## 8. How our code follows the labs

| Lab | What we reused |
|---|---|
| Lab 2 | Plain JavaScript in the browser: DOM, `fetch()` with `async/await`, `textContent` for safe output |
| Lab 3 | REST design: plural resource URLs, correct methods and status codes, one error shape `{ error: { code, message } }` |
| Lab 4 | Express MVC: `routes/` -> `controllers/` (check input with `checkText()`-style helpers, `sendError()`, `try { } catch (error) { next(error) }`) -> `services/`; a central error handler; 404 for unknown routes; 415 for non-JSON bodies; REST Client `requests.http` |
| Lab 5 | Neon with `@neondatabase/serverless` and `` sql`...${value}` `` queries; `schema.sql` run in the Neon SQL Editor; `.env` + `.env.example`; `CORS_ORIGINS`; `/api/health`; `config.js` as the only frontend file that knows the API URL; `vercel.json` security headers; one repo deployed as two Vercel projects (Root Directory `backend` and `frontend`); optional Cloudflare Turnstile |
| Lab 7 | `app.js` (the app, exported) separate from `server.js` (PC) and `lambda.js` (Lambda, with serverless-http); the zip built by `npm run zip`; Lambda + IAM role + DynamoDB; API Gateway HTTP API with explicit routes and the `$default` stage; the website in an S3 bucket; `/api/health` says where it runs (`lambda:familydose-family`) |
| Lab 8 | scrypt password hashing and sessions stored in the database (any copy of the function can check them), sliding-window rate limiter (429), input validation, security headers, audit log lines; on Floci: Secrets Manager for the secrets, SNS + SQS for reminder events, EventBridge for the schedule, CloudWatch Logs, one numbered script per AWS service (`infra/services/01-10`) |
| Lectures 2, 4, 5, 7, 8 | PaaS + serverless on a public cloud; CDN and HTTPS; managed database (DBaaS); security in layers; operations (logs, health checks, free-tier cost limits) |

What is **new** (not in the labs) and why: openFDA (the project needs an external API), Resend (sending emails),
and a Cloudflare Worker cron job for the Vercel copy (Vercel's free plan only runs cron once a day; reminders need
every 5 minutes). On Floci the same job is run by an EventBridge rule instead.
