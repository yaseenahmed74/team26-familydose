# FamilyDose: Family Medication Schedule (Team 26)

Introduction to Cloud Computing (25CSCI37H), British University in Egypt.

Families track medicines per member with dose times, duration and refill dates. A shared daily checklist shows what
was taken and what was missed, reminder emails go out before each dose, and refill alerts go out before a medicine runs out.

- **Website:** https://YOUR-WEB-PROJECT.vercel.app
- **API:** https://YOUR-API-PROJECT.vercel.app/api/health

## Team and services

| Service | Owner | Main files |
|---|---|---|
| Family & Member Management (+ shared auth, deployment) | Yaseen Ahmed | `backend/*/family*`, `backend/*/auth*`, `backend/app.js`, `frontend/js/family.js`, `frontend/js/auth.js` |
| Medication & Refill Management (+ database, openFDA) | Ahmed Yasser | `backend/*/medication*`, `backend/db/`, `frontend/js/medications.js` |
| Reminder & Adherence (+ cron, emails, security, tests) | Yazeed Aly | `backend/*/adherence*`, `backend/services/emailService.js`, `worker/`, `frontend/js/checklist.js`, `tests/` |

## Architecture

```
Browser -> frontend/ (Vercel, static CDN) -> backend/ (Vercel Function: Node.js + Express) -> Neon Postgres
                                                  |-> openFDA drug label API (medicine lookup)
                                                  |-> Resend (emails)
Cloudflare Worker (cron */5 min) -> POST /api/internal/jobs/all (secret job key) -> backend/
```

## Repository structure

```
backend/
  app.js, server.js          Express app (exported) and local starter
  routes/                    URL -> controller (one file per service)
  controllers/               validate input, choose status codes
  services/                  business logic + SQL
  middleware/                auth (sessions, job key) and security (headers, rate limit, audit log)
  utils/                     errors and validation helpers
  db/                        schema.sql and the database connection
frontend/                    index.html, css/, js/ (one file per service), vercel.json (security headers)
worker/                      Cloudflare cron Worker
tests/api-tests.js           71 automated API tests (run against local or deployed API)
docs/                        how-it-works.md, api.md, deployment.md, team-workflow.md
```

## Run it locally

1. `cd backend && npm install`
2. `cp .env.example .env` and paste your Neon `DATABASE_URL` (run `db/schema.sql` in the Neon SQL Editor first).
3. `npm run dev` -> http://localhost:3000/api/health?db=1
4. New terminal: `cd frontend && npm start` -> http://localhost:8080
5. Tests: `node tests/api-tests.js http://localhost:3000`

## Branching and merging

`main` is protected (pull request + 1 approval). Each member works on their own branch, opens a pull request that the
others review, and merges into `main`. Vercel deploys `main` automatically after every merge. See `docs/team-workflow.md`.
