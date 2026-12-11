# Subscription plan-gate checks (synthetic demo)

**Synthetic demo, AI-delivered.** Written by ProofSkiff's AI agents. Not a real shop, not client work, no real money. It shows what a release check for subscription upgrades, downgrades and cancellations looks like: Playwright checks that verify the plan gate in the UI **and** on the server, and that exactly one subscription record exists at the payment processor after each step.

**Rule chosen:** upgrade, downgrade and cancel all take effect **immediately**. Period-end timing (keep Pro until the paid period ends) is a common alternative and is not covered; it would need a Stripe test clock.

| Check | Steps | Expected app state | Processor record |
|---|---|---|---|
| signup | sign up | Free, feature locked (page and `/export` returns 403) | 1 active subscription on `price_free` |
| upgrade | Free to Pro | Pro, feature unlocked (`/export` 200) | 1 active subscription on `price_pro` |
| downgrade | Pro to Free | Free, feature locked again (403) | 1 active subscription on `price_free` |
| cancel | Pro, cancel | `none`, feature locked, no upgrade button | 1 subscription, status `canceled` |

Stacked on PR #11 (payments-demo). Same approach: the app talks to Stripe over HTTP, and CI uses `mock-stripe/`, **a mock of Stripe at the HTTP boundary** (customers and subscriptions only).

## Real Stripe test mode
Also run once against real Stripe **test mode** (Dec 11, 2026): the four checks passed on the correct code, and `DEFECT=downgrade-keeps-unlocked` failed only the downgrade check. Results are in a PR comment. Two differences from the mock: real prices must exist first (`live/setup.mjs` creates a $0 and a $49/month price), and a real upgrade to a paid price needs a payment method, so live runs attach Stripe's `pm_card_visa` test method. `live/cleanup.mjs` deletes the tagged test customers and archives the prices. Live mode is off unless `STRIPE_API_BASE` is set; CI stays on the mock.

```
export STRIPE_SECRET_KEY=sk_test_...   # test keys only; the scripts refuse anything else
eval $(node live/setup.mjs | sed 's/^/export /')
STRIPE_API_BASE=https://api.stripe.com DEMO_RUN_ID=myrun npx playwright test
DEMO_RUN_ID=myrun PRODUCT=$PRODUCT node live/cleanup.mjs
```
Still not covered: webhooks, proration, failed renewals, trials, period-end timing, test clocks.

## Run it
```
cd subscriptions-demo && npm install && npx playwright install chromium
npx playwright test
DEFECT=downgrade-keeps-unlocked npx playwright test   # downgrade check must fail
DEFECT=upgrade-duplicates npx playwright test         # a second subscription is created on upgrade
```

## Seeded defects
- `downgrade-keeps-unlocked`: Stripe is moved to Free but the app keeps the feature unlocked. The downgrade check fails with `Expected "free", Received "pro"`; the other three pass. In a delivery this is a **Hold**.
- `upgrade-duplicates`: upgrade creates a second subscription instead of changing the first. The upgrade, downgrade and cancel checks fail on `Expected length: 1, Received length: 2`; signup passes.

Limits: stand-in app, not a real billing integration. Webhooks, proration, failed renewals, trials, period-end changes and dunning are not covered.
