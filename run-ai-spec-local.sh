#!/usr/bin/env bash
# Run the AI-authored spec locally (no Docker) against any pinned app revision (full SHA).
# Usage: ./run-ai-spec-local.sh <full-app-sha>     Needs git, tar, Node, npm. No Docker.
# Exit: 0 = pass (Ship), 1 = seeded/confirmed test failure (Hold), 2/3/4/5 = setup or runner stopped, NO verdict (4 includes Chromium unable to start).
set -u
rev=${1:?usage: run-ai-spec.sh <full-app-sha>}
here=$(cd "$(dirname "$0")" && pwd)
git -C "$here" cat-file -e "$rev^{commit}" 2>/dev/null || git -C "$here" fetch -q origin "$rev" || exit 2
short=${rev:0:7}
# The spec starts its own server on port 3000; another listener there would make the result meaningless.
node -e "const s=require('net').connect(3000,'127.0.0.1');s.on('connect',()=>process.exit(1));s.on('error',()=>process.exit(0))" || {
  echo "Port 3000 is already in use by another program. Stop it and rerun. No test was run, so this is neither Ship nor Hold." >&2; exit 3; }
work="$here/.ai-run-$short"
rm -rf "$work"; mkdir -p "$work/out"
git -C "$here" archive "$rev" | tar -x -C "$work"
mkdir -p "$work/ai-authored"
cp "$here/ai-authored/checkout-double-submit.generated.spec.js" "$work/ai-authored/"
cp "$here/playwright.ai.config.js" "$work/"
rm -rf "$work/tests"   # only the AI spec runs; the app code is untouched
cd "$work"
# Setup failures (npm, browser download) must never look like a failed test: exit 4, no verdict.
${PSRUN_NPM:-npm} install --no-audit --no-fund || { echo "Setup failed (npm install). No test was run, so this is neither Ship nor Hold." >&2; exit 4; }
${PSRUN_NPX:-npx} playwright install chromium || { echo "Setup failed (Chromium install). No test was run, so this is neither Ship nor Hold." >&2; exit 4; }
# Preflight: Chromium must be able to start. Missing system libraries (common on Linux) would otherwise fail the test and read as Hold.
${PSRUN_NODE:-node} -e "const {chromium}=require('@playwright/test');chromium.launch().then(b=>b.close()).then(()=>process.exit(0),e=>{console.error(String(e.message||e).split('\n')[0]);process.exit(1)})" || {
  echo "Chromium can't start on this machine (missing system libraries?). On Linux run: npx playwright install --with-deps chromium. No test was run, so this is neither Ship nor Hold." >&2; exit 4; }
rm -f test-results/report.json
OUT_DIR="$work/out" ${PSRUN_NPX:-npx} playwright test -c playwright.ai.config.js
rc=$?
if [ "$rc" -ne 0 ]; then
  # Hold only if the report shows a test that ran and failed, with no run-level error (e.g. server did not start).
  node -e "const r=require('./test-results/report.json');process.exit(r.stats.unexpected>0&&!(r.errors&&r.errors.length)?0:1)" 2>/dev/null     && rc=1 || { echo "Runner failed before a test could fail (browser, server or config). No verdict: neither Ship nor Hold." >&2; rc=5; }
fi
echo "app $rev exit $rc (evidence: $work/out)"
exit $rc
