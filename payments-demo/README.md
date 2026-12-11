# Payment outcomes and refund checks (synthetic demo)

**Synthetic demo, AI-delivered.** Written by ProofSkiff's AI agents. Not a real shop, not client work, no real money. It shows what a release check for payment outcomes looks like: four Playwright checks, each verifying the order status **and** that exactly one charge or refund record exists at the payment processor.

| Check | Input | Expected order status | Processor records |
|---|---|---|---|
| success | card 4242 4242 4242 4242 | `paid` | 1 succeeded charge, 0 refunds |
| decline | card 4000 0000 0000 0002 | `payment_failed` | 1 failed charge, 0 succeeded, 0 refunds |
| cancel | cancel before paying | `cancelled` | no PaymentIntent, no charge |
| full refund | pay, then "Refund in full" | `refunded` | 1 refund of the full $49.00, charge `refunded` |

## How Stripe is used
The app (`app/server.mjs`) calls Stripe's HTTP API with PaymentIntents (`pm_card_visa`, `pm_card_chargeDeclined` are Stripe's documented test tokens) and Refunds. CI has no Stripe secret, so by default `STRIPE_API_BASE` points at `mock-stripe/`, **a mock of Stripe at the HTTP boundary** (only the four calls the demo makes). To limit drift, the same checks were also run against real Stripe **test mode** (4 of 4 passed; seeded defect caught), and `scripts/live-smoke.mjs` compares the call shapes. That run caught one real difference (`payment_method_types` is rejected by current accounts), which is fixed.

## Run it
```
cd payments-demo && npm install && npx playwright install chromium
npx playwright test                                   # app + mock Stripe
STRIPE_API_BASE=https://api.stripe.com STRIPE_SECRET_KEY=sk_test_... npx playwright test   # real test mode
DEFECT=refund-keeps-paid npx playwright test          # seeded defect: the refund check must fail
```

## Seeded defect
`DEFECT=refund-keeps-paid` makes the refund succeed at Stripe but leave the order `paid`. The refund check fails with `Expected "refunded", Received "paid"`; the other three still pass. In a delivery this is a **Hold**.

Limits: this is a small stand-in app, not a Medusa or Stripe-plugin integration; webhooks, partial refunds, 3-D Secure and disputes are not covered.
