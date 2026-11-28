# Deployment guide (lead: Yaseen Ahmed, all members support)

Everything here uses **free plans with no payment details**. Do it **after all three pull requests are merged
into `main`** (see `docs/team-workflow.md`). Take a screenshot at every step marked 📸, because the report's section 6 needs them.

| Part | Platform | What it runs |
|---|---|---|
| Database | Neon (free) | Postgres |
| API | Vercel project 1 (Root Directory `backend`) | Express as one serverless function |
| Website | Vercel project 2 (Root Directory `frontend`) | Static HTML/CSS/JS on the CDN |
| Cron job | Cloudflare Workers (free) | Calls the API every 5 minutes |
| Emails | Resend (free) | Reminder and refill emails |

One GitHub repository, two Vercel projects. The only difference between them is the Root Directory (same as Lab 5).

---

## Step 1: Neon database 📸

1. Go to neon.tech and sign in with GitHub. Create a project: name `familydose`, Postgres 17, region **AWS US East**.
2. Open **SQL Editor**, paste the whole of `backend/db/schema.sql` and click **Run**. 📸 the list of tables
   (users, sessions, families, family_memberships, members, invites, medications, refills, dose_logs, notifications).
3. Click **Connect**, keep **Connection pooling** on, and copy the connection string
   (`postgresql://...-pooler...neon.tech/neondb?sslmode=require`). This is `DATABASE_URL`. Never commit it or put it in a screenshot.

## Step 2: API on Vercel 📸

1. Make a job key (any long random text). In a terminal:
   `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`. Save it, because you need it twice.
2. vercel.com > **Add New > Project** > import `yaseenahmed74/team26-familydose`.
3. Settings:

| Setting | Value |
|---|---|
| Project Name | `familydose-api` |
| Root Directory | `backend` |
| Framework Preset | Express (detected automatically) |
| Env `DATABASE_URL` | the Neon string from Step 1 |
| Env `NODE_ENV` | `production` |
| Env `CORS_ORIGINS` | `http://localhost:8080` (the website is added in Step 4) |
| Env `JOB_KEY` | the key from step 1 |
| Env `EMAIL_FROM` | `FamilyDose <onboarding@resend.dev>` |

4. **Deploy**. Then open `https://familydose-api.vercel.app/api/health?db=1`. You must see
   `{"status":"ok","environment":"production","runtime":"vercel","database":"ok"}`. 📸

> If the name `familydose-api` is taken, Vercel gives another domain. Use **your real API domain** everywhere below.

## Step 3: Website on Vercel 📸

1. In `frontend/js/config.js` replace `YOUR-API-PROJECT` with your API domain (e.g. `familydose-api`).
2. In `frontend/vercel.json` replace `YOUR-API-PROJECT` in `connect-src` the same way.
3. Commit on a branch (`deploy-config`), open a PR, merge it.
4. Vercel > **Add New > Project** > import the **same** repository again:

| Setting | Value |
|---|---|
| Project Name | `familydose-web` |
| Root Directory | `frontend` |
| Framework Preset | Other |
| Build / Output / Install | leave empty |
| Environment variables | none (the frontend has no secrets) |

5. Deploy and open `https://familydose-web.vercel.app`. A CORS error in the browser console is **expected** until Step 4.

## Step 4: Connect website and API 📸

1. API project > **Settings > Environment Variables** > edit `CORS_ORIGINS` to
   `http://localhost:8080,https://familydose-web.vercel.app` (no slash at the end).
2. **Deployments > ... > Redeploy** (environment changes only apply after a redeploy).
3. Open the website, create an account, create a family, add a member and a medicine due in a few minutes.
   F12 > **Network**: you see OPTIONS (204) then POST (201) to the API. 📸
4. Check the security headers: `curl -I https://familydose-web.vercel.app` (Windows: `curl.exe -I ...`). 📸

## Step 5: Cloudflare cron Worker (lead: Yazeed Aly) 📸

Why Cloudflare? Vercel's free plan only allows a cron job **once a day**, and reminders must run every few minutes.

1. dash.cloudflare.com > sign up (free) > **Workers & Pages > Create > Create Worker** > name `familydose-cron` > **Deploy**.
2. **Edit code**: delete the sample, paste the whole of `worker/index.js`, **Deploy**.
3. Worker > **Settings > Variables and Secrets** > Add:
   - `API_URL` (Text): `https://familydose-api.vercel.app`
   - `JOB_KEY` (**Secret**): the same job key as in Vercel
4. Worker > **Settings > Trigger events** (or **Triggers**) > **Add > Cron Trigger** > `*/5 * * * *` > Add. 📸
5. After 5 minutes open the Worker's **Logs** (enable them if asked): each run shows `"status":202` and the job summary. 📸
   (Command-line alternative: `cd worker && npx wrangler deploy && npx wrangler secret put JOB_KEY`.)

## Step 6: Emails with Resend 📸

1. resend.com > sign up **with the email you will use as the family admin in the demo**.
2. **API Keys > Create API Key** (permission: Sending access). Copy it once.
3. API project on Vercel > add env `RESEND_API_KEY` = the key > **Redeploy**.
4. Test: add a medicine with a dose time ~10 minutes from now. Within 5 minutes you get
   "Reminder: ... at HH:MM". Stock of 3 days or less also sends "Refill soon: ...". 📸 the emails.

> Free Resend accounts **without a verified domain** can only send to the email you signed up with.
> Other family members' emails are recorded as `failed` in the `notifications` table (see Limitations in the report).
> Verifying a domain you own (Resend > Domains) removes this limit.

## Step 7 (optional): Cloudflare Turnstile bot check

1. Cloudflare > **Turnstile > Add widget** > hostname `familydose-web.vercel.app` > Managed.
2. Site key -> `TURNSTILE_SITE_KEY` in `frontend/js/config.js` (public, safe to commit).
3. Secret key -> `TURNSTILE_SECRET_KEY` env in the API project > Redeploy.

## Step 8: Prove it works (report section 9) 📸

From the repository folder on a laptop (Node 20+):

```bash
# Windows PowerShell: $env:JOB_KEY="..."; $env:TEST_ORIGIN="https://familydose-web.vercel.app"; node tests/api-tests.js https://familydose-api.vercel.app
JOB_KEY=your-job-key TEST_ORIGIN=https://familydose-web.vercel.app node tests/api-tests.js https://familydose-api.vercel.app
```

It runs 71 tests against the **deployed** API and writes `tests/results.md` (a ready table for the report). 📸 the terminal.
Then in Neon > **Tables**, look at `dose_logs`, `medications` and `notifications` for database evidence. 📸

## Troubleshooting

| Problem | Fix |
|---|---|
| `/api/health?db=1` says `database: unreachable` or 500 `DATABASE_NOT_CONFIGURED` | `DATABASE_URL` missing or wrong in the API project; fix it and **Redeploy** |
| Website shows "Cannot reach the server" | `frontend/js/config.js` still has `YOUR-API-PROJECT`, or a typo in the domain |
| CORS error in the console | `CORS_ORIGINS` must list the exact website URL, `https://`, no slash at the end; then Redeploy |
| Browser console: "Refused to connect ... Content Security Policy" | `connect-src` in `frontend/vercel.json` still has `YOUR-API-PROJECT` |
| Worker logs show 401 | `JOB_KEY` differs between Cloudflare and Vercel (and Vercel was not redeployed after changing it) |
| No reminder email | Resend key missing (emails are only logged), or recipient is not your Resend account email |
| 429 Too many requests while testing | The login limiter works; wait one minute |
| Vercel build "No entrypoint found" | Root Directory must be `backend` (API) or `frontend` (website) |
