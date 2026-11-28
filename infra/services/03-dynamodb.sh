#!/usr/bin/env bash
set -euo pipefail
# [3/10] DynamoDB: FamilyDoseDrugCache (owner: Ahmed Yasser)
# Saves openFDA search results for 24 hours, so the same search does not call openFDA again.
# Key: term (the searched word, lower case). Items expire through the expiresAt attribute (TTL).
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [3/10] DynamoDB: ${CACHE_TABLE} ==="
ok awsl dynamodb create-table --table-name "$CACHE_TABLE" \
  --attribute-definitions AttributeName=term,AttributeType=S \
  --key-schema AttributeName=term,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST
awsl dynamodb wait table-exists --table-name "$CACHE_TABLE"
ok awsl dynamodb update-time-to-live --table-name "$CACHE_TABLE" \
  --time-to-live-specification "Enabled=true,AttributeName=expiresAt"
echo "[3/10] done: ${CACHE_TABLE}"
