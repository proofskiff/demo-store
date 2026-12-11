#!/usr/bin/env bash
# Builds evidence/ from a fresh test run against a running stack:
#   - 10x flakiness screen (--repeat-each=10 --retries=0) unless SKIP_10X=1
#   - one normal run: HTML report, traces of normal tests, final screenshots, twin proofs
#   - evidence/PR_BODY.md
#   - sanitisation of cookies / tokens / passwords (fails if anything is left)
# Exits non-zero if any test failed, but still writes the evidence.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if ! scripts/stack.sh status >/dev/null; then
  echo "stack is not up: run scripts/stack.sh up first" >&2
  scripts/stack.sh status
  exit 2
fi

rm -rf evidence test-results playwright-report
mkdir -p evidence

rc=0
if [ "${SKIP_10X:-0}" != 1 ]; then
  echo "[evidence] 10x flakiness screen..."
  mkdir -p evidence/10x
  PW_JSON_OUT=test-results/results-10x.json PW_HTML_OUT=test-results/html-10x \
    npx playwright test --repeat-each=10 --retries=0 --project=meta --project=journeys --output test-results/10x-artifacts \
    >evidence/10x/run.log 2>&1 || rc=1
  tail -3 evidence/10x/run.log
  rm -rf test-results/10x-artifacts test-results/html-10x test-results/twin-proofs
  # The admin flow edits one shared order/inventory item, so its repeats run one at a time (parallel repeats collide).
  echo "[evidence] admin flow 3x serial screen..."
  PW_JSON_OUT=test-results/results-10x-admin.json PW_HTML_OUT=test-results/html-10x-admin \
    npx playwright test --project=admin --repeat-each=3 --retries=0 --workers=1 --output test-results/10x-admin-artifacts \
    >evidence/10x/admin.log 2>&1 || rc=1
  tail -3 evidence/10x/admin.log
  rm -rf test-results/10x-admin-artifacts test-results/html-10x-admin
fi

echo "[evidence] normal run..."
npx playwright test >evidence/run.log 2>&1 || rc=1
tail -3 evidence/run.log

cp -r playwright-report evidence/report
cp test-results/results.json evidence/results.json
node scripts/collect-evidence.mjs || rc=1

python3 -I scripts/sanitize_evidence.py evidence \
  "${DEMO_CUSTOMER_PASSWORD:-demo-customer-password}" \
  "${ADMIN_PASSWORD:-demo-admin-password}" \
  "${JWT_SECRET:-proofskiff-demo-jwt-secret}" \
  "${COOKIE_SECRET:-proofskiff-demo-cookie-secret}" || rc=1

echo "[evidence] done (rc=$rc): $(find evidence -type f | wc -l) files, $(du -sh evidence | cut -f1)"
exit $rc
