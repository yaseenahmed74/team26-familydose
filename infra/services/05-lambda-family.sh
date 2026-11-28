#!/usr/bin/env bash
set -euo pipefail
# [5/10] Lambda: familydose-family (owner: Yaseen Ahmed)
# Family & Member service + shared sign-in: auth, families, members, invites, caregiver access.
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [5/10] Lambda: familydose-family ==="
build_zip
lambda_env infra/out/env-family.json \
  NODE_ENV=production SECRET_ID="$SECRET_ID" CORS_ORIGINS="$WEBSITE_ORIGIN" \
  EMAIL_FROM="FamilyDose <onboarding@resend.dev>"
deploy_function familydose-family lambda.handler familydose-family-role infra/out/env-family.json
echo "[5/10] done: familydose-family"
