# Journey 4: Discount code SAVE10

**Summary:** With the $100.00 notebook in the cart, entering promotion code SAVE10 takes $10 off and the cart's Total shows $90.00.

## Goal
A promotion code reduces what the shopper is shown as the amount due.

## Test data
- Product at **$100.00**, Free Shipping, US region with **no tax**
- Promotion **SAVE10**: standard, manual code, fixed **$10 off** the order (USD)
- Guest shopper

## Steps
1. Find the notebook and add it to the cart.
2. Open the cart. **Total** shows **$100.00**.
3. Click **Add Promotion Code(s)**, type `SAVE10` and click **Apply**.

## Agreed expected outcome
The code **SAVE10** is listed as applied, a **Discount** line appears, and the **Total** row shows exactly **$90.00**.
Shared check: `expectOrderTotal(page, '$90.00')`.

## What the twin proves
After adding the item, the twin registers a fault scoped to *its own* cart id, setting `cart.total = 99`. It applies SAVE10 normally (the Discount line still appears), asserts the proxy **served** the altered total (the proof records `before: 90, after: 99`), and asserts that the **same** `expectOrderTotal(page, '$90.00')` throws an assertion error whose **received value** (`matcherResult.actual`, not the message) is exactly **"Total$99.00"**. Timeouts, navigation errors, a missing element or an unserved fault all fail the twin. `test.fail()` is not used, and no HTML is rewritten in the browser.

## Out of scope
- Proves the **displayed** total after the code is checked. It doesn't prove that a payment processor charged $90.00, nor other promotion rules (expiry, usage limits, stacking, percentage codes).
- Medusa's promotion engine is exercised only for this one fixed-amount code.
