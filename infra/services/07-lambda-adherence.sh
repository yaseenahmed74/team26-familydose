#!/usr/bin/env bash
set -euo pipefail
# [7/10] Lambda: familydose-adherence + familydose-reminder-job (owner: Yazeed Aly)
#   familydose-adherence     daily checklist, taking doses, adherence history (called by API Gateway)
#   familydose-reminder-job  the scheduled job: builds doses, marks missed ones, sends reminders and
#                            refill alerts (called by EventBridge every 5 minutes, see 09-eventbridge.sh)
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [7/10] Lambda: familydose-adherence + familydose-reminder-job ==="
build_zip
lambda_env infra/out/env-adherence.json \
  NODE_ENV=production SECRET_ID="$SECRET_ID" CORS_ORIGINS="$WEBSITE_ORIGIN" \
  REMINDER_TOPIC_ARN="$TOPIC_ARN" EMAIL_FROM="FamilyDose <onboarding@resend.dev>"
deploy_function familydose-adherence lambda.handler familydose-adherence-role infra/out/env-adherence.json
deploy_function familydose-reminder-job lambda-jobs.handler familydose-adherence-role infra/out/env-adherence.json
echo "[7/10] done: familydose-adherence, familydose-reminder-job"
