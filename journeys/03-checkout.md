# Journey 3: Checkout with the manual test payment

**Summary:** A signed-in customer checks out the $100.00 notebook with a US address, free shipping and Medusa's built-in manual payment provider, and ends on the order confirmation page showing a $100.00 total.

## Goal
A customer can complete checkout and gets a clear order confirmation.

## Test data
- Signed-in seeded customer (one per test worker: `buyer-<n>@proofskiff.test`). The login happens once in the setup project.
- Address: 1 Demo Street, Austin, TX 78701, US
- Shipping: **Free Shipping** ($0.00)
- Payment: **Manual Payment** (`pp_system_default`, Medusa's system default). No real payment provider, no Stripe.
- Region: United States, USD, no tax

## Steps
1. Find the notebook and add it to the cart (as in Journey 2), then open the cart.
2. Click **Go to checkout**.
3. Enter the shipping address and click **Continue to delivery**.
4. Choose **Free Shipping** and click **Continue to payment**.
5. Choose **Manual Payment** and click **Continue to review**.
6. Click **Place order**.

## Agreed expected outcome
The confirmation page says **"Your order was placed successfully."**, shows **"Order number: N"**, and the summary's **Total** row reads **$100.00**.
Shared check: `expectOrderConfirmed(page, { total: '$100.00' })`.

## What the twin proves
Before placing the order, the twin registers a fault scoped to *its own* customer id. The fault applies only to `GET /store/orders/...` and sets `order.total = 99`. The twin places the order, asserts the proxy served the altered order, and asserts that the **same** check throws an assertion error whose **received value** (`matcherResult.actual`, not the message) is exactly **"Total$99.00"**. This proves the confirmation total comes from the placed order and is really checked.

## Out of scope
- **Proves the displayed total is checked, not that a payment processor charged it.** The manual provider moves no money.
- Taxes, paid shipping, address validation, saved addresses, guest checkout, order emails.
