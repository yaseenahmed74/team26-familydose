#!/usr/bin/env bash
set -euo pipefail
# [2/10] IAM: one role per service, each with only the permissions that service needs
# (owner: Yaseen Ahmed; each policy file in infra/iam/ belongs to the service's owner).
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [2/10] IAM roles and policies ==="
make_role() {
  local role="$1" policy="$2" file="$3"
  ok awsl iam create-role --role-name "$role" --assume-role-policy-document file://infra/iam/trust-policy.json
  ok awsl iam create-policy --policy-name "$policy" --policy-document "file://infra/iam/${file}"
  awsl iam attach-role-policy --role-name "$role" --policy-arn "arn:aws:iam::${ACCOUNT_ID}:policy/${policy}"
  echo "  $role -> $policy"
}
make_role familydose-family-role     familydose-family-access     family-policy.json
make_role familydose-medication-role familydose-medication-access medication-policy.json
make_role familydose-adherence-role  familydose-adherence-access  adherence-policy.json
echo "[2/10] done: 3 roles"
