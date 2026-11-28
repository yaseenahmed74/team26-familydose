# Deployment on Floci (AWS emulator) (lead: Yaseen Ahmed, each member owns their service's part)

FamilyDose runs in two places with the **same code**:

| | Public cloud (live URL) | AWS on Floci (Labs 7 and 8) |
|---|---|---|
| Website | Vercel (static, CDN) | **S3** bucket `familydose-web` |
| API | one Vercel Function | **API Gateway** HTTP API + **Lambda**, one function per service |
| Database | Neon Postgres | the **same Neon** database (`DATABASE_URL` kept in **Secrets Manager**) |
| Scheduled job | Cloudflare Worker cron | **EventBridge** rule `rate(5 minutes)` -> job Lambda |
| Reminder events | (emails only) | **SNS** topic -> **SQS** queue |
| openFDA cache | none | **DynamoDB** table |
| Permissions | env variables | one **IAM** role per service (least privilege) |
| Logs | Vercel logs | **CloudWatch Logs** per function |

Floci is a free copy of AWS that runs in Docker on your laptop (https://floci.io). Everything below uses
the real AWS CLI commands; only the endpoint (`http://localhost:4566`) and the account (`000000000000`) differ.

## Which AWS services each student's service uses

| Student | Service | AWS services (own part) | Files |
|---|---|---|---|
| Yaseen Ahmed | Family & Member + sign-in, deployment | **Lambda** `familydose-family`, **API Gateway** `familydose-http-api`, **S3** `familydose-web`, **Secrets Manager** `familydose/config`, **IAM** `familydose-family-role` | `backend/lambda.js`, `backend/utils/secrets.js`, `infra/services/01, 02, 05, 08, 10`, `infra/setup-floci.sh` |
| Ahmed Yasser | Medication & Refill | **Lambda** `familydose-medications`, **DynamoDB** `FamilyDoseDrugCache`, **IAM** `familydose-medication-role`, **CloudWatch Logs** | `backend/services/drugCache.js`, `infra/services/03, 06`, `infra/iam/medication-policy.json` |
| Yazeed Aly | Reminder & Adherence | **Lambda** `familydose-adherence` + `familydose-reminder-job`, **EventBridge** `familydose-every-5-minutes`, **SNS** `familydose-reminder-events`, **SQS** `familydose-reminder-queue`, **CloudWatch Logs** | `backend/lambda-jobs.js`, `backend/services/reminderEvents.js`, `infra/services/04, 07, 09`, `infra/check-floci.sh` |

API Gateway sends every route **only** to the function of the service that owns it (see `08-api-gateway.sh`),
so each service runs, scales and logs on its own, while the code is shared like in our Vercel version.

```
Browser -> S3 (website, localhost:4566/familydose-web)
        -> API Gateway (HTTP API, 27 routes) -> Lambda familydose-family       -> Neon
                                            -> Lambda familydose-medications  -> Neon, DynamoDB cache, openFDA
                                            -> Lambda familydose-adherence    -> Neon
EventBridge (every 5 min) -> Lambda familydose-reminder-job -> Neon, Resend email, SNS -> SQS
All functions: secrets from Secrets Manager, logs in CloudWatch Logs, one IAM role per service
```

## What you need (once)

- Docker Desktop (running), Node.js 20+, Git Bash (comes with Git for Windows), AWS CLI v2
- `backend/.env` with `DATABASE_URL` (the Neon string) and `JOB_KEY` (copy `backend/.env.example`).
  It is git-ignored; the setup copies these values into Secrets Manager.

## Build everything (about 2 minutes)

In Git Bash, in the project folder:

```bash
docker compose -f infra/floci/docker-compose.yml up -d     # start Floci
bash infra/setup-floci.sh                                  # all 10 steps
bash infra/check-floci.sh                                  # 18 checks + evidence
```

Then open:

- Website: http://localhost:4566/familydose-web/index.html
- Floci Dash (looks like the AWS Console): http://localhost:4566/_floci/ui
- Health: `<API URL printed by the setup>/api/health?db=1` -> `"runtime":"lambda:familydose-family","database":"ok"`

Run all 71 API tests against Floci:

```bash
JOB_KEY=<your job key> TEST_ORIGIN=http://localhost:4566 node tests/api-tests.js "$(cat infra/out/api-url.txt)"
```

Changed the code? Run `bash infra/setup-floci.sh` again: every step is safe to repeat and updates what exists.

## The 10 steps (each is a script you can run on its own)

| # | Script | Owner | What it creates |
|---|---|---|---|
| 1 | `01-secrets-manager.sh` | Yaseen | secret `familydose/config` = DATABASE_URL, JOB_KEY, RESEND_API_KEY from `backend/.env` |
| 2 | `02-iam.sh` | Yaseen | 3 roles, each with its own policy from `infra/iam/` |
| 3 | `03-dynamodb.sh` | Ahmed | table `FamilyDoseDrugCache` (key `term`, TTL on `expiresAt`) |
| 4 | `04-sns-sqs.sh` | Yazeed | topic `familydose-reminder-events`, queue `familydose-reminder-queue`, subscription |
| 5 | `05-lambda-family.sh` | Yaseen | function `familydose-family` |
| 6 | `06-lambda-medications.sh` | Ahmed | function `familydose-medications` (env `DRUG_CACHE_TABLE`) |
| 7 | `07-lambda-adherence.sh` | Yazeed | functions `familydose-adherence` and `familydose-reminder-job` (env `REMINDER_TOPIC_ARN`) |
| 8 | `08-api-gateway.sh` | Yaseen | HTTP API, 3 integrations, 27 routes, stage `$default`, invoke permissions |
| 9 | `09-eventbridge.sh` | Yazeed | rule `rate(5 minutes)` -> `familydose-reminder-job` |
| 10 | `10-s3-website.sh` | Yaseen | bucket `familydose-web` with the website (FLOCI_API filled in) |

## Screenshots for the report (📸)

1. Git Bash: the end of `setup-floci.sh` (the summary box) and `check-floci.sh` (18 passed).
2. Floci Dash: Lambda > Functions (4 functions), DynamoDB > FamilyDoseDrugCache > items, S3 > familydose-web,
   SQS > familydose-reminder-queue (messages), Secrets Manager (name only, never the value), IAM > Roles.
3. CloudWatch Logs > `/aws/lambda/familydose-reminder-job`: a `"trigger":"eventbridge"` line every 5 minutes.
4. The website at `localhost:4566/familydose-web/index.html` and DevTools Network showing calls to `execute-api`.
5. The 71 tests passing against the API Gateway URL.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Floci is not running` | Start Docker Desktop, then `docker compose -f infra/floci/docker-compose.yml up -d` |
| `backend/.env needs DATABASE_URL and JOB_KEY` | Create `backend/.env` from `.env.example` and fill both |
| Health says `database: unreachable` | Wrong `DATABASE_URL` in `.env`: fix it and run `bash infra/services/01-secrets-manager.sh` |
| `$'\r': command not found` | The script has Windows line endings: `git checkout -- infra` (the repo forces LF via `.gitattributes`) |
| Website shows "Cannot reach the server" | Run `bash infra/services/10-s3-website.sh` again and press Ctrl+F5 |
| The first request is slow | Cold start: Floci starts the Lambda container (a few seconds), the next requests are fast |
| `lambda.zip` is old | `REBUILD_ZIP=1 bash infra/services/05-lambda-family.sh` (or run `setup-floci.sh`, which always rebuilds) |
