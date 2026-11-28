#!/usr/bin/env bash
set -euo pipefail
# [8/10] API Gateway: familydose-http-api (owner: Yaseen Ahmed)
# One HTTP API in front of the three service functions. Each route goes ONLY to the function of the
# service that owns it; any other request is stopped by API Gateway with 404 before Lambda runs.
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [8/10] API Gateway: ${API_NAME} ==="
API_ID=$(awsl apigatewayv2 get-apis --query "Items[?Name=='${API_NAME}'].ApiId | [0]" --output text)
if [ -z "$API_ID" ] || [ "$API_ID" = "None" ]; then
  API_ID=$(awsl apigatewayv2 create-api --name "$API_NAME" --protocol-type HTTP --query ApiId --output text)
  echo "  created API $API_ID"
fi

integration() {   # one integration per function (reused if it exists)
  local fn="arn:aws:lambda:us-east-1:${ACCOUNT_ID}:function:$1" id
  id=$(awsl apigatewayv2 get-integrations --api-id "$API_ID" \
    --query "Items[?IntegrationUri=='${fn}'].IntegrationId | [0]" --output text)
  if [ -z "$id" ] || [ "$id" = "None" ]; then
    id=$(awsl apigatewayv2 create-integration --api-id "$API_ID" --integration-type AWS_PROXY \
      --payload-format-version 2.0 --integration-uri "$fn" --query IntegrationId --output text)
  fi
  echo "$id"
}
FAMILY=$(integration familydose-family)
MEDICATIONS=$(integration familydose-medications)
ADHERENCE=$(integration familydose-adherence)

EXISTING=$(awsl apigatewayv2 get-routes --api-id "$API_ID" --query "Items[].RouteKey" --output text | tr '\t' '\n')
route() {        # route "METHOD /path" integration-id
  if ! echo "$EXISTING" | grep -qxF "$1"; then
    awsl apigatewayv2 create-route --api-id "$API_ID" --route-key "$1" --target "integrations/$2" > /dev/null
  fi
  printf "  %-50s -> %s\n" "$1" "$3"
}

# Family & Member service + sign-in (Yaseen Ahmed)
for R in "GET /api/health" "POST /api/auth/register" "POST /api/auth/login" "POST /api/auth/logout" \
         "GET /api/auth/me" "PATCH /api/auth/me" "POST /api/families" \
         "GET /api/families/{familyId}/overview" "POST /api/families/{familyId}/members" \
         "PUT /api/members/{memberId}" "DELETE /api/members/{memberId}" \
         "POST /api/families/{familyId}/invites" "POST /api/invites/accept" \
         "GET /api/families/{familyId}/people" "PUT /api/families/{familyId}/caregivers/{userId}/access" \
         "OPTIONS /{proxy+}"; do
  route "$R" "$FAMILY" familydose-family
done
# Medication & Refill service (Ahmed Yasser)
for R in "GET /api/medicines/search" "GET /api/members/{memberId}/medications" \
         "POST /api/members/{memberId}/medications" "GET /api/medications/{medicationId}" \
         "PUT /api/medications/{medicationId}" "PATCH /api/medications/{medicationId}/stop" \
         "POST /api/medications/{medicationId}/refills"; do
  route "$R" "$MEDICATIONS" familydose-medications
done
# Reminder & Adherence service (Yazeed Aly)
for R in "GET /api/families/{familyId}/checklist" "PATCH /api/doses/{doseId}" \
         "GET /api/members/{memberId}/adherence" "POST /api/internal/jobs/{job}"; do
  route "$R" "$ADHERENCE" familydose-adherence
done

ok awsl apigatewayv2 create-stage --api-id "$API_ID" --stage-name '$default' --auto-deploy

# Only this API may call the three functions
for FN in familydose-family familydose-medications familydose-adherence; do
  ok awsl lambda add-permission --function-name "$FN" --statement-id apigw-invoke \
    --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:us-east-1:${ACCOUNT_ID}:${API_ID}/*"
done

API_URL="http://${API_ID}.execute-api.localhost.floci.io:4566"
echo "$API_URL" > infra/out/api-url.txt
echo "[8/10] done: $API_URL"
