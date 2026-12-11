#!/usr/bin/env bash
# Run the AI-authored spec locally (no Docker) against any pinned app revision (full SHA).
# Usage: ./run-ai-spec-local.sh <full-app-sha>     Needs git, tar, Node, npm. No Docker.
# Exit code is the test's: 0 = pass (Ship), non-zero = fail (Hold).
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
npm install --no-audit --no-fund && npx playwright install chromium && OUT_DIR="$work/out" npx playwright test -c playwright.ai.config.js
rc=$?
echo "app $rev exit $rc (evidence: $work/out)"
exit $rc
