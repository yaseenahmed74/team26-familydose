#!/usr/bin/env bash
set -euo pipefail
# Builds the WHOLE FamilyDose deployment on Floci in one go (owner: Yaseen Ahmed).
# Before: Floci is running (docker compose -f infra/floci/docker-compose.yml up -d)
#         and backend/.env has DATABASE_URL (Neon) and JOB_KEY.
# Run from the project folder in Git Bash:   bash infra/setup-floci.sh
# Each step is also a script of its own in infra/services/ (safe to run again).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/services/_lib.sh"

if ! curl -s -o /dev/null "${ENDPOINT}/_floci/health"; then
  echo "Floci is not running. Start it first:  docker compose -f infra/floci/docker-compose.yml up -d" >&2
  exit 1
fi

export REBUILD_ZIP=1          # always package the latest code
build_zip
export REBUILD_ZIP=0

for script in "${SCRIPT_DIR}"/services/[0-9][0-9]-*.sh; do
  echo ""
  bash "$script"
done

API_URL=$(cat infra/out/api-url.txt)
echo ""
echo "=================================================================="
echo " FamilyDose on Floci: ready"
echo "=================================================================="
printf "%-18s %s\n" "Website (S3):"    "${WEBSITE_ORIGIN}/${BUCKET}/index.html"
printf "%-18s %s\n" "API Gateway:"     "${API_URL}"
printf "%-18s %s\n" "Health check:"    "${API_URL}/api/health?db=1"
printf "%-18s %s\n" "Lambda:"          "familydose-family, familydose-medications, familydose-adherence, familydose-reminder-job"
printf "%-18s %s\n" "DynamoDB:"        "${CACHE_TABLE}"
printf "%-18s %s\n" "SNS -> SQS:"      "${TOPIC_NAME} -> ${QUEUE_NAME}"
printf "%-18s %s\n" "EventBridge:"     "familydose-every-5-minutes -> familydose-reminder-job"
printf "%-18s %s\n" "Secrets Manager:" "${SECRET_ID}"
printf "%-18s %s\n" "IAM roles:"       "familydose-family-role, familydose-medication-role, familydose-adherence-role"
printf "%-18s %s\n" "Database:"        "Neon Postgres (DATABASE_URL in the secret)"
printf "%-18s %s\n" "Floci Dash:"      "${ENDPOINT}/_floci/ui"
echo "=================================================================="
echo "Next: bash infra/check-floci.sh"
