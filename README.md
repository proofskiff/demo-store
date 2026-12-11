Demo, not client work. Runs the unmodified Medusa DTC Starter (MIT). Not affiliated with Medusa.
> ProofSkiff's AI agents write and run release checks on your own PR and give a Ship or Hold call on the exact commit tested. Examples: [Ship on PR #9](https://github.com/proofskiff/demo-store/pull/9#issuecomment-7604927705) · [Hold on PR #10](https://github.com/proofskiff/demo-store/releases/tag/v0.1.1-pr10-hold) · [Book a free 20-minute walkthrough](https://proofskiff.com/book/?utm_source=github&utm_medium=readme&utm_campaign=demo-store-top)
> Synthetic samples, same method: [PR #11: Stripe test-mode payments](https://github.com/proofskiff/demo-store/pull/11) covers success, decline, cancel and full refund; the seeded defect, a refund that leaves the order "paid", fails the refund check.  
> Synthetic sample: [PR #12: subscription plan gates](https://github.com/proofskiff/demo-store/pull/12) covers upgrade, downgrade and cancel with mock Stripe; the seeded defects are a downgrade that keeps Pro unlocked and an upgrade that creates a duplicate subscription.
> **Start here:** [PR #9 Ship comment](https://github.com/proofskiff/demo-store/pull/9#issuecomment-7604927705) · [Runnable tax and refund tests](https://github.com/proofskiff/demo-store/tree/runnable-guides) (see `e2e/GUIDES.md`) · [Field Notes](https://proofskiff.com/field-notes/?utm_source=github&utm_medium=readme&utm_campaign=field-notes) · [No-CI example](https://github.com/proofskiff/demo-store/tree/no-ci-example) ([guide with exit codes](https://github.com/proofskiff/demo-store/blob/2b20b917e9542fef62d4b206f64b00a9a80d97cb/AI-AUTHORED-SPEC.md) · [run script](https://github.com/proofskiff/demo-store/blob/2b20b917e9542fef62d4b206f64b00a9a80d97cb/run-ai-spec-local.sh))
> **[Hosted checkout evidence](https://proofskiff.com/sample-delivery/)** · **[Sample pull request #1](https://github.com/proofskiff/demo-store/pull/1)**
> **[Live ProofSkiff report on PR #9](https://github.com/proofskiff/demo-store/pull/9#issuecomment-7604927705)** (Ship on the full tested SHA, posted by the ProofSkiff bot) · **[Book a free 20-minute walkthrough](https://proofskiff.com/book/?utm_source=github&utm_medium=readme&utm_campaign=demo-store)**
> Prefer GitHub? [Request a release check](../../issues/new?template=release-check-request.yml). Issues are public, so teams with private release details should [book the free walkthrough](https://proofskiff.com/book/?utm_source=github&utm_medium=readme&utm_campaign=demo-store) instead.
>
> Does your team still check an order, inventory, or dispatch workflow by hand before a release? [Email us the check and the result you expect](mailto:hello@proofskiff.com?subject=One%20release%20check). A made-up example is enough.

# ProofSkiff sample delivery: Medusa DTC Starter

This is the sample pull request behind "See a sample pull request" on proofskiff.com. It covers five customer journeys of an online store, each turned into a Playwright end-to-end test. Each test comes with a **twin** that proves its check would catch a wrong result, plus evidence a buyer can read without a call: [`evidence/PR_BODY.md`](evidence/PR_BODY.md).

| # | Journey | Shared check | Twin fault (scoped to the test's own record) |
|---|---|---|---|
| 1 | [Sign-up](journeys/01-sign-up.md) | `expectSignedIn` | `customer.first_name` → "Mallory" |
| 2 | [Find & add to cart](journeys/02-find-and-add-to-cart.md) | `expectProductInCart` | `cart.items.0.total` → 99 |
| 3 | [Checkout (manual payment)](journeys/03-checkout.md) | `expectOrderConfirmed` | `order.total` → 99 |
| 4 | [Discount SAVE10 → $90.00](journeys/04-discount-code.md) | `expectOrderTotal` | `cart.total` → 99 |
| 5 | [Order history](journeys/05-order-history.md) | `expectOrderInHistory` | the new order is dropped from `orders` |

## Layout

```
store/upstream/        git submodule: medusajs/dtc-starter @ e28c34a (unmodified)
scripts/stack.sh       up | down | status | reset: Postgres, Medusa, fault proxy, storefront
scripts/seed.mjs       seed via documented Admin/Store APIs (idempotent)
fault-proxy/           dependency-free Node proxy between storefront and backend (demo fixture only)
e2e/                   Playwright suite (TypeScript): setup project, shared checks, journeys, twin-helper self-test
journeys/              journey cards (goal, data, steps, expected outcome, twin, out of scope)
scripts/evidence.sh    10x screen + run + sanitised evidence/ + PR_BODY.md
.github/workflows/     CI for ubuntu-latest
```

## Run it

Requirements: Node ≥ 22.23.4, pnpm 10.11.1, Postgres 16 binaries (`initdb`, `pg_ctl`) and Chromium for Playwright. No Docker, no Redis.

```bash
git submodule update --init
(cd store/upstream && pnpm install --frozen-lockfile)
pnpm install
scripts/stack.sh up            # first run: migrate, admin user, medusa build, seed, next build
npx playwright test            # 5 journeys + 5 twins + twin-helper self-test
npx playwright test --repeat-each=10 --retries=0   # flakiness screen
scripts/evidence.sh            # writes evidence/ (and PR_BODY.md)
scripts/stack.sh down
```

Ports (all 127.0.0.1): storefront 8000 (open http://localhost:8000/us), Medusa 9000, fault proxy 9100, fault control 9101, Postgres 5432. If `DATABASE_URL` is set, for example to a CI service container, the local Postgres is skipped.

## How the twins work

The storefront renders carts, orders and the customer **server-side**, so browser-level request interception can't change what it shows. The storefront's backend URL therefore points at [`fault-proxy/`](fault-proxy/README.md). A twin:

1. registers a fault for **its own** cart, customer or order id;
2. drives the real UI so the storefront fetches through the proxy;
3. asserts the proxy reports the altered value **was served**;
4. asserts that the **same** check function the normal test uses throws an **assertion error whose received value is the wrong value** (`expectCheckRejects(() => expectOrderTotal(page, '$90.00'), /^Total\s*\$99\.00$/)`). The helper judges the assertion's structured `matcherResult.actual`, never its message, because the message also contains the expected value and any custom message. A twin can give a RegExp, tested against the received value, or a predicate over a structured value. Journey 5 uses a predicate: its received order list must be non-empty, contain the control order and not contain the target.

A timeout, navigation error, missing element, unserved fault, or an assertion without a received value fails the twin. `test.fail()` is not used, and nothing is rewritten in the browser. `e2e/meta/twin-helper.spec.ts` tests these rules.

## Honesty notes

- The manual payment provider moves no money. The tests prove what the shopper is **shown**, not what a processor charged.
- Seed data adds a US/USD region on top of the starter's own EUR demo data, which its migration scripts create.
- The demo passwords and secrets in `scripts/` are throwaway values for a disposable localhost database. The evidence is scrubbed of cookies, tokens and passwords, and `scripts/evidence.sh` fails if any remain.

See [STATUS.md](STATUS.md) for current state, measured numbers and open issues. Licence: MIT ([LICENSE](LICENSE)); upstream credit in [NOTICE](NOTICE).
