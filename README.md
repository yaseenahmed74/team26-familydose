# FamilyDose: Family Medication Schedule (Team 26)

Introduction to Cloud Computing (25CSCI37H), British University in Egypt.

Families track medicines per member with dose times, duration and refill dates. A shared daily checklist shows what
was taken and what was missed, reminder emails go out before each dose, and refill alerts go out before a medicine runs out.

- **Website (Vercel):** https://team26-familydose-frontend.vercel.app
- **API (Vercel):** https://familydose-api.vercel.app/api/health?db=1
- **AWS version (Floci):** S3 website + API Gateway + one Lambda per service, built with one script: see `docs/floci-deployment.md`

## Team and services

| Service | Owner | Main files | AWS services on Floci |
|---|---|---|---|
| Family & Member Management (+ shared auth, deployment) | Yaseen Ahmed | `backend/*/family*`, `backend/*/auth*`, `backend/app.js`, `backend/lambda.js`, `frontend/js/family.js`, `frontend/js/auth.js` | Lambda, API Gateway, S3, Secrets Manager, IAM |
| Medication & Refill Management (+ database, openFDA) | Ahmed Yasser | `backend/*/medication*`, `backend/services/drugCache.js`, `backend/db/`, `frontend/js/medications.js` | Lambda, DynamoDB, IAM, CloudWatch Logs |
| Reminder & Adherence (+ cron, emails, security, tests) | Yazeed Aly | `backend/*/adherence*`, `backend/services/emailService.js`, `backend/services/reminderEvents.js`, `backend/lambda-jobs.js`, `worker/`, `frontend/js/checklist.js`, `tests/` | Lambda, EventBridge, SNS, SQS, CloudWatch Logs |

## Architecture

```
Browser -> frontend/ (Vercel, static CDN) -> backend/ (Vercel Function: Node.js + Express) -> Neon Postgres
                                                  |-> openFDA drug label API (medicine lookup)
                                                  |-> Resend (emails)
Cloudflare Worker (cron */5 min) -> POST /api/internal/jobs/all (secret job key) -> backend/
```

Same code on AWS (Floci, Labs 7 and 8):

```
Browser -> S3 familydose-web -> API Gateway (HTTP API) -> Lambda familydose-family       -> Neon Postgres
                                                     -> Lambda familydose-medications  -> Neon, DynamoDB cache, openFDA
                                                     -> Lambda familydose-adherence    -> Neon
EventBridge rate(5 minutes) -> Lambda familydose-reminder-job -> Neon, Resend, SNS -> SQS
Secrets Manager (DATABASE_URL, JOB_KEY), one IAM role per service, CloudWatch Logs per function
```

## Repository structure

```
backend/
  app.js, server.js          Express app (exported) and local starter
  lambda.js, lambda-jobs.js  the same app on AWS Lambda, and the scheduled job function
  routes/                    URL -> controller (one file per service)
  controllers/               validate input, choose status codes
  services/                  business logic + SQL
  middleware/                auth (sessions, job key) and security (headers, rate limit, audit log)
  utils/                     errors and validation helpers
  db/                        schema.sql and the database connection
frontend/                    index.html, css/, js/ (one file per service), vercel.json (security headers)
worker/                      Cloudflare cron Worker
infra/                       Floci/AWS deployment: setup-floci.sh, services/01-10 (one script per AWS step), iam/ policies
tests/api-tests.js           71 automated API tests (run against local or deployed API)
docs/                        how-it-works.md, api.md, deployment.md (Vercel), floci-deployment.md (AWS on Floci), team-workflow.md
```

## Run it locally

1. `cd backend && npm install`
2. `cp .env.example .env` and paste your Neon `DATABASE_URL` (run `db/schema.sql` in the Neon SQL Editor first).
3. `npm run dev` -> http://localhost:3000/api/health?db=1
4. New terminal: `cd frontend && npm start` -> http://localhost:8080
5. Tests: `node tests/api-tests.js http://localhost:3000`

## Run it on Floci (AWS emulator)

Docker Desktop running, then in Git Bash: `docker compose -f infra/floci/docker-compose.yml up -d`,
`bash infra/setup-floci.sh`, `bash infra/check-floci.sh`. Details: `docs/floci-deployment.md`.

## Branching and merging

`main` is protected (pull request + 1 approval). Each member works on their own branch, opens a pull request that the
others review, and merges into `main`. Vercel deploys `main` automatically after every merge. See `docs/team-workflow.md`.
