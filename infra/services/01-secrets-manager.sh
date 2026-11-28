#!/usr/bin/env bash
set -euo pipefail
# [1/10] Secrets Manager: familydose/config (owner: Yaseen Ahmed)
# Copies DATABASE_URL, JOB_KEY and RESEND_API_KEY from backend/.env into one secret.
# The Lambda functions only get the secret's NAME; they read the values at start-up (utils/secrets.js).
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [1/10] Secrets Manager: ${SECRET_ID} ==="
DATABASE_URL="$(env_value DATABASE_URL)"
JOB_KEY="$(env_value JOB_KEY)"
RESEND_API_KEY="$(env_value RESEND_API_KEY)"
if [ -z "$DATABASE_URL" ] || [ -z "$JOB_KEY" ]; then
  echo "  backend/.env needs DATABASE_URL and JOB_KEY (copy backend/.env.example to backend/.env and fill them in)" >&2
  exit 1
fi
node -e '
  const [file, db, job, resend] = process.argv.slice(1);
  require("fs").writeFileSync(file, JSON.stringify({ DATABASE_URL: db, JOB_KEY: job, RESEND_API_KEY: resend }));
' infra/out/secret.json "$DATABASE_URL" "$JOB_KEY" "$RESEND_API_KEY"

if awsl secretsmanager describe-secret --secret-id "$SECRET_ID" > /dev/null 2>&1; then
  awsl secretsmanager put-secret-value --secret-id "$SECRET_ID" --secret-string file://infra/out/secret.json > /dev/null
else
  awsl secretsmanager create-secret --name "$SECRET_ID" \
    --description "FamilyDose database URL, job key and email key" \
    --secret-string file://infra/out/secret.json > /dev/null
fi
rm -f infra/out/secret.json        # the values now live only in Secrets Manager
echo "[1/10] done: ${SECRET_ID} (values are not printed)"
