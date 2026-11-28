#!/usr/bin/env bash
# Checks the whole Floci deployment and prints the evidence for the report (owner: Yazeed Aly).
# Run from the project folder in Git Bash:   bash infra/check-floci.sh
# It does not change anything except one test call of the reminder job.
source "$(dirname "${BASH_SOURCE[0]}")/services/_lib.sh"

PASS=0; FAIL=0
check() {        # check "what" command...
  local name="$1"; shift
  if "$@" > /dev/null 2>&1; then echo "  PASS  $name"; PASS=$((PASS + 1)); else echo "  FAIL  $name"; FAIL=$((FAIL + 1)); fi
}
has() { grep -q "$1"; }

API_URL=$(cat infra/out/api-url.txt 2>/dev/null || true)
API_ID=$(echo "$API_URL" | sed -E 's#http://([^.]+)\..*#\1#')

echo "=== Yaseen Ahmed: Family service (Lambda + API Gateway + S3 + Secrets Manager + IAM) ==="
check "Lambda familydose-family is Active" \
  bash -c "aws --endpoint-url $ENDPOINT lambda get-function --function-name familydose-family --query Configuration.State --output text | grep -q Active"
check "API Gateway ${API_NAME} exists with the \$default stage" \
  bash -c "aws --endpoint-url $ENDPOINT apigatewayv2 get-stages --api-id $API_ID --query 'Items[].StageName' --output text | grep -q default"
check "GET /api/health?db=1 answers ok from Lambda and reaches Neon" \
  bash -c "curl -s '$API_URL/api/health?db=1' | grep -q '\"database\":\"ok\"'"
check "Unknown route is stopped by API Gateway (404 Not Found)" \
  bash -c "curl -s -X DELETE '$API_URL/api/families/1' | grep -q 'Not Found'"
check "CORS preflight from the S3 website is allowed" \
  bash -c "curl -s -i -X OPTIONS '$API_URL/api/auth/login' -H 'Origin: $WEBSITE_ORIGIN' -H 'Access-Control-Request-Method: POST' | grep -qi 'access-control-allow-origin: $WEBSITE_ORIGIN'"
check "Secret ${SECRET_ID} exists (value not printed)" \
  awsl secretsmanager describe-secret --secret-id "$SECRET_ID"
check "Website index.html is served from S3" \
  bash -c "curl -s '$WEBSITE_ORIGIN/$BUCKET/index.html' | grep -q FamilyDose"
check "IAM role familydose-family-role exists" awsl iam get-role --role-name familydose-family-role

echo ""
echo "=== Ahmed Yasser: Medication service (Lambda + DynamoDB + IAM + CloudWatch Logs) ==="
check "Lambda familydose-medications is Active" \
  bash -c "aws --endpoint-url $ENDPOINT lambda get-function --function-name familydose-medications --query Configuration.State --output text | grep -q Active"
check "DynamoDB table ${CACHE_TABLE} is ACTIVE" \
  bash -c "aws --endpoint-url $ENDPOINT dynamodb describe-table --table-name $CACHE_TABLE --query Table.TableStatus --output text | grep -q ACTIVE"
check "Medicine routes go to the medications function (401 without sign-in)" \
  bash -c "curl -s '$API_URL/api/medicines/search?q=pan' | grep -q UNAUTHORIZED"
check "IAM role familydose-medication-role exists" awsl iam get-role --role-name familydose-medication-role
check "CloudWatch log group /aws/lambda/familydose-medications exists" \
  bash -c "aws --endpoint-url $ENDPOINT logs describe-log-groups --log-group-name-prefix /aws/lambda/familydose-medications --query 'logGroups[].logGroupName' --output text | grep -q medications"

echo ""
echo "=== Yazeed Aly: Reminder & Adherence service (Lambda + EventBridge + SNS + SQS + CloudWatch Logs) ==="
check "Lambda familydose-adherence is Active" \
  bash -c "aws --endpoint-url $ENDPOINT lambda get-function --function-name familydose-adherence --query Configuration.State --output text | grep -q Active"
check "EventBridge rule runs every 5 minutes" \
  bash -c "aws --endpoint-url $ENDPOINT events describe-rule --name familydose-every-5-minutes --query ScheduleExpression --output text | grep -q 'rate(5 minutes)'"
check "EventBridge target is familydose-reminder-job" \
  bash -c "aws --endpoint-url $ENDPOINT events list-targets-by-rule --rule familydose-every-5-minutes --query 'Targets[].Arn' --output text | grep -q familydose-reminder-job"
check "SQS queue is subscribed to the SNS topic" \
  bash -c "aws --endpoint-url $ENDPOINT sns list-subscriptions-by-topic --topic-arn $TOPIC_ARN --query 'Subscriptions[].Protocol' --output text | grep -q sqs"
check "Reminder job runs (test call, like EventBridge does)" \
  bash -c "aws --endpoint-url $ENDPOINT lambda invoke --function-name familydose-reminder-job --payload '{\"job\":\"all\"}' --cli-binary-format raw-in-base64-out infra/out/job-result.json && grep -q ranAt infra/out/job-result.json"

echo ""
echo "Result: ${PASS} passed, ${FAIL} failed"
echo ""
echo "--- Evidence for the report ---"
echo "API Gateway routes:";    awsl apigatewayv2 get-routes --api-id "$API_ID" --query "Items[].[RouteKey]" --output text | sort
echo "Lambda functions:";      awsl lambda list-functions --query "Functions[?starts_with(FunctionName,'familydose')].[FunctionName,Runtime,Handler,State]" --output table
echo "Last job result:";       cat infra/out/job-result.json 2>/dev/null; echo
echo "Drug search cache (DynamoDB):"; awsl dynamodb scan --table-name "$CACHE_TABLE" --query "Items[].[term.S, savedAt.S]" --output table
QUEUE_URL=$(awsl sqs get-queue-url --queue-name "$QUEUE_NAME" --query QueueUrl --output text)
echo "Reminder events waiting in SQS:"; awsl sqs get-queue-attributes --queue-url "$QUEUE_URL" --attribute-names ApproximateNumberOfMessages --query Attributes.ApproximateNumberOfMessages --output text
echo ""
echo "Website: ${WEBSITE_ORIGIN}/${BUCKET}/index.html"
echo "API:     ${API_URL}"
[ "$FAIL" -eq 0 ]
