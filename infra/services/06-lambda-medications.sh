#!/usr/bin/env bash
set -euo pipefail
# [6/10] Lambda: familydose-medications (owner: Ahmed Yasser)
# Medication & Refill service: medicines, schedules, stock, refills, openFDA search (+ DynamoDB cache).
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [6/10] Lambda: familydose-medications ==="
build_zip
lambda_env infra/out/env-medications.json \
  NODE_ENV=production SECRET_ID="$SECRET_ID" CORS_ORIGINS="$WEBSITE_ORIGIN" \
  DRUG_CACHE_TABLE="$CACHE_TABLE"
deploy_function familydose-medications lambda.handler familydose-medication-role infra/out/env-medications.json
echo "[6/10] done: familydose-medications"
