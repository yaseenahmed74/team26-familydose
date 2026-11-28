#!/usr/bin/env bash
set -euo pipefail
# [9/10] EventBridge: familydose-every-5-minutes -> familydose-reminder-job (owner: Yazeed Aly)
# The AWS version of our Cloudflare cron Worker: every 5 minutes EventBridge calls the job function.
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [9/10] EventBridge: familydose-every-5-minutes ==="
RULE_ARN=$(awsl events put-rule --name familydose-every-5-minutes \
  --schedule-expression "rate(5 minutes)" --state ENABLED \
  --description "Build doses, mark missed doses, send reminders and refill alerts" \
  --query RuleArn --output text)
ok awsl lambda add-permission --function-name familydose-reminder-job --statement-id eventbridge-invoke \
  --action lambda:InvokeFunction --principal events.amazonaws.com --source-arn "$RULE_ARN"
cat > infra/out/targets.json <<JSON
[{ "Id": "reminder-job",
   "Arn": "arn:aws:lambda:us-east-1:${ACCOUNT_ID}:function:familydose-reminder-job",
   "Input": "{\"job\":\"all\"}" }]
JSON
awsl events put-targets --rule familydose-every-5-minutes --targets file://infra/out/targets.json > /dev/null
echo "[9/10] done: rate(5 minutes) -> familydose-reminder-job"
