#!/usr/bin/env bash
set -euo pipefail
# [10/10] S3: familydose-web, the website (owner: Yaseen Ahmed)
# Uploads the frontend with the Floci API address filled in, then the site is at
#   http://localhost:4566/familydose-web/index.html
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [10/10] S3: ${BUCKET} ==="
API_URL=$(cat infra/out/api-url.txt 2>/dev/null || true)
if [ -z "$API_URL" ]; then echo "  run 08-api-gateway.sh first" >&2; exit 1; fi

# A copy of the frontend with FLOCI_API set (the file in the repository keeps it empty)
rm -rf infra/out/web && mkdir -p infra/out/web
cp -r frontend/index.html frontend/css frontend/js frontend/img infra/out/web/
sed -i.bak "s#^const FLOCI_API = '';#const FLOCI_API = '${API_URL}';#" infra/out/web/js/config.js
rm -f infra/out/web/js/config.js.bak
grep -q "FLOCI_API = 'http" infra/out/web/js/config.js || { echo "  could not set FLOCI_API" >&2; exit 1; }

ok awsl s3 mb "s3://${BUCKET}"
# Upload each type with the right Content-Type (some Windows PCs guess it wrongly)
awsl s3 cp infra/out/web/index.html "s3://${BUCKET}/index.html" --content-type "text/html; charset=utf-8" > /dev/null
awsl s3 cp infra/out/web/css "s3://${BUCKET}/css" --recursive --content-type text/css > /dev/null
awsl s3 cp infra/out/web/js  "s3://${BUCKET}/js"  --recursive --content-type text/javascript > /dev/null
awsl s3 cp infra/out/web/img "s3://${BUCKET}/img" --recursive --content-type image/svg+xml > /dev/null
awsl s3 ls "s3://${BUCKET}" --recursive
echo "[10/10] done: ${WEBSITE_ORIGIN}/${BUCKET}/index.html"
