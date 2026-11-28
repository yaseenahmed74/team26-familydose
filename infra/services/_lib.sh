# Shared settings and helpers for infra/services/*.sh (owner: Yaseen Ahmed).
# Every service script sources this file, so each one can also run on its own, for example:
#   bash infra/services/03-dynamodb.sh
# Run everything from the project folder in Git Bash (Windows) or a terminal (Mac/Linux).

# Floci accepts any keys; these are NOT real AWS keys.
export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test
export AWS_DEFAULT_REGION=us-east-1
export AWS_PAGER=""
export ENDPOINT="http://localhost:4566"
export ACCOUNT_ID="000000000000"
export MSYS_NO_PATHCONV=1            # Git Bash: do not turn /aws/... into C:/Program Files/...

LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PROJECT_ROOT="$(cd "${LIB_DIR}/../.." && pwd)"
cd "$PROJECT_ROOT"
mkdir -p infra/out

# Names used by all scripts
export SECRET_ID="familydose/config"
export CACHE_TABLE="FamilyDoseDrugCache"
export TOPIC_NAME="familydose-reminder-events"
export TOPIC_ARN="arn:aws:sns:us-east-1:${ACCOUNT_ID}:${TOPIC_NAME}"
export QUEUE_NAME="familydose-reminder-queue"
export BUCKET="familydose-web"
export API_NAME="familydose-http-api"
export WEBSITE_ORIGIN="http://localhost:4566"
export RUNTIME="nodejs24.x"

awsl() {
  aws --endpoint-url "$ENDPOINT" "$@"
}

# Run a create command; "already exists" is fine, so every script can be run again safely.
ok() {
  local output
  if ! output=$("$@" 2>&1); then
    if echo "$output" | grep -qiE 'already exists|ResourceInUseException|ResourceConflictException|EntityAlreadyExists|BucketAlreadyOwnedByYou|QueueAlreadyExists|TopicAlreadyExists|ResourceExistsException|ConflictException'; then
      echo "  (already exists, skipping)"
    else
      echo "$output" >&2
      return 1
    fi
  fi
}

# Reads one value from backend/.env (never printed). Usage: env_value DATABASE_URL
env_value() {
  [ -f backend/.env ] || return 0
  grep -E "^$1=" backend/.env | head -1 | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

# Builds backend/lambda.zip once (all three service functions use the same zip).
build_zip() {
  if [ -f backend/lambda.zip ] && [ "${REBUILD_ZIP:-0}" != "1" ]; then return 0; fi
  echo "  building backend/lambda.zip (npm install + npm run zip)"
  (cd backend && npm install --no-audit --no-fund --loglevel=error && npm run zip --silent)
}

# Writes the Lambda environment variables as JSON (safe for values with spaces or < >).
# Usage: lambda_env file.json KEY=value KEY=value ...
lambda_env() {
  local file="$1"; shift
  node -e '
    const vars = {};
    for (const pair of process.argv.slice(2)) { const i = pair.indexOf("="); vars[pair.slice(0, i)] = pair.slice(i + 1); }
    require("fs").writeFileSync(process.argv[1], JSON.stringify({ Variables: vars }));
  ' "$file" "$@"
}

# Creates the function, or updates its code and settings if it already exists.
# Usage: deploy_function NAME HANDLER ROLE_NAME ENV_JSON_FILE
deploy_function() {
  local name="$1" handler="$2" role="$3" envfile="$4"
  if awsl lambda get-function --function-name "$name" > /dev/null 2>&1; then
    awsl lambda update-function-code --function-name "$name" --zip-file fileb://backend/lambda.zip > /dev/null
    awsl lambda wait function-updated-v2 --function-name "$name"
    awsl lambda update-function-configuration --function-name "$name" --handler "$handler" \
      --role "arn:aws:iam::${ACCOUNT_ID}:role/${role}" --timeout 20 --memory-size 512 \
      --environment "file://${envfile}" > /dev/null
    awsl lambda wait function-updated-v2 --function-name "$name"
    echo "  updated $name"
  else
    awsl lambda create-function --function-name "$name" --runtime "$RUNTIME" --handler "$handler" \
      --role "arn:aws:iam::${ACCOUNT_ID}:role/${role}" --zip-file fileb://backend/lambda.zip \
      --timeout 20 --memory-size 512 --environment "file://${envfile}" > /dev/null
    awsl lambda wait function-active-v2 --function-name "$name"
    echo "  created $name"
  fi
  ok awsl logs create-log-group --log-group-name "/aws/lambda/${name}"
}
