#!/usr/bin/env bash
# Run the AI-authored spec against any pinned app revision (full SHA).
# Usage: ./run-ai-spec.sh <full-app-sha>     Needs git, tar, Docker.
# Exit code is the test's: 0 = pass (Ship), non-zero = fail (Hold).
set -u
rev=${1:?usage: run-ai-spec.sh <full-app-sha>}
here=$(cd "$(dirname "$0")" && pwd)
git -C "$here" cat-file -e "$rev^{commit}" 2>/dev/null || git -C "$here" fetch -q origin "$rev" || exit 2
short=${rev:0:7}
work="$here/.ai-run-$short"
rm -rf "$work"; mkdir -p "$work/out"
git -C "$here" archive "$rev" | tar -x -C "$work"
mkdir -p "$work/ai-authored"
cp "$here/ai-authored/checkout-double-submit.generated.spec.js" "$work/ai-authored/"
cp "$here/playwright.ai.config.js" "$work/"
rm -rf "$work/tests"   # only the AI spec runs; the app code is untouched
cd "$work"
OUT_DIR="$work/out" docker compose -p "pskf-ai-$short" run --rm --build test npx playwright test -c playwright.ai.config.js
rc=$?
docker compose -p "pskf-ai-$short" down -v >/dev/null 2>&1
echo "app $rev exit $rc (evidence: $work/out)"
exit $rc
