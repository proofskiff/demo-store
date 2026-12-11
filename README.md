# nocicheck
Synthetic checkout (no real payments) plus one Playwright test: submitting the same checkout twice leaves one order and one test payment. No CI config.
Run: `OUT_DIR=$PWD/out docker compose -p pskf-nocicheck run --rm --build test`
