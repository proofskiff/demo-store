# Runnable guide tests

Two Playwright specs turn written ProofSkiff guides into tests anyone can rerun. All data is synthetic.

| Spec | Guide | Playwright project |
|---|---|---|
| `e2e/tax/tax-address-change.spec.ts` | [212: discount codes and tax totals at checkout](https://proofskiff.com/test-discount-codes-tax-totals-checkout-before-release/) (scenario 3, tax after an address change) | `tax` |
| `e2e/refund/partial-capture-refund.spec.ts` | [226: refunds and partial captures](https://proofskiff.com/test-refunds-partial-captures-before-release/) | `refund` |

## Setup (clean checkout)

Base: Medusa DTC Starter pinned at `store/upstream` (`e28c34a`), Medusa 2.23.2, Playwright 1.65.2, Node 22+.

```
git clone --recurse-submodules -b runnable-guides https://github.com/proofskiff/demo-store && cd demo-store
docker compose -p pskf-guides -f e2e/docker-compose.yml up -d
docker cp . pskf-guides-runner-1:/work/        # then, in the container: chown -R to the non-root user you run as
docker exec -it pskf-guides-runner-1 bash
  (cd store/upstream && pnpm install --frozen-lockfile) && pnpm install --frozen-lockfile && npx playwright install chromium
  unset DATABASE_URL; BACKEND_NODE_ENV=development scripts/stack.sh up    # ~80 s: Postgres, seed, fault proxy :9100, storefront
```

Notes:
- **In-container Postgres.** `scripts/stack.sh up` starts a local Postgres inside the runner when `DATABASE_URL` is unset. Leave it unset. A separate Postgres container timed out during Medusa migrations.
- **CRLF.** A Windows clone can turn `scripts/*.sh`, `scripts/*.mjs` and `fault-proxy/*.mjs` into CRLF files, which fail with `\r: command not found`. `.gitattributes` forces LF on checkout. If you copied files from a Windows tree anyway, run `sed -i 's/\r$//' scripts/*.sh scripts/*.mjs fault-proxy/*.mjs`.
- `docker cp` files are root-owned; chown them to the user that runs the stack (Postgres refuses to run as root).
- The `tax` project depends on the `setup` project (logs in seeded customers); `refund` is API only and does not.

Tear down: `docker compose -p pskf-guides -f e2e/docker-compose.yml down -v`.

## Guide 212: tax recalculates after a shipping-address change

```
npx playwright test --project=tax --reporter=list
```
Expected pass output (names abbreviated): 1 test in `tax/tax-address-change.spec.ts` passes, `1 passed`. Amounts it asserts:
address A (Texas, 5%) shows $3.50 tax / $73.50 total; address B (California, 8%) shows $5.60 / $75.60; the reopened order (fresh browser context, and the Admin API read) saves discount $10.00 before tax, tax **$5.60** and total **$75.60**.
Setup: $80.00 product, seeded coupon `SAVE10` ($10 fixed), $0.00 shipping; the TX/CA tax regions are created and deleted by the test.

Seeded fault:
```
TAX_MUTATION=stale-tax TAX_OUT=test-results/tax-mutation npx playwright test --project=tax --reporter=list
```
Expected: `1 failed`, with `saved tax equals the recalculated amount for address B — Expected: 5.6, Received: 3.5` (total shows $73.50, not $75.60).

## Guide 226: partial capture and a retried refund

```
npx playwright test --project=refund --reporter=list
```
Expected pass output: 1 test in `refund/partial-capture-refund.spec.ts` passes, `1 passed`. Amounts: authorized $75.00, captured $47.25, exactly 1 refund of $12.40, $34.85 still refundable (captured minus refunded, not the $62.60 you get from the authorization).
Medusa has no refund idempotency of its own: the single refund comes from the test's client reading saved refunds before resending.

Seeded faults (one at a time):
```
REFUND_MUTATION=authorized-as-captured npx playwright test --project=refund --reporter=list
REFUND_MUTATION=duplicate-refund       npx playwright test --project=refund --reporter=list
```
Expected: `1 failed` each.
- `authorized-as-captured`: `captured amount shows 47.25, not the authorized 75.00 — Expected: 47.25, Received: 75`
- `duplicate-refund`: `number of refunds after the retried $12.40 refund — Expected: 1, Received: 2`

## What the faults are

`TAX_MUTATION`, `REFUND_MUTATION` (and `TAX_OUT`, the output folder for the mutation run) are environment variables read by the specs. Each registers a rewrite on the demo fault proxy (`fault-proxy/`), scoped to the order the test just placed, so the **read response** shows a wrong number. They are injected read responses that prove the assertions would catch that wrong number. They are not defects in Medusa, and nothing in the store is modified.

## Results recorded so far

Run once or twice in a throwaway container (compose project removed afterwards) on the commits these specs came from: both pass as-is, and each seeded fault fails with the messages above. They have not been run in GitHub Actions, and this branch has no pull request, so no bot request runs.
