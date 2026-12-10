# ProofSkiff sample delivery: 5 customer journeys for the Medusa DTC Starter

> **Demo, not client work.** It runs the unmodified [Medusa DTC Starter](https://github.com/medusajs/dtc-starter) (MIT) at commit `e28c34a1707b413d3af5cf808a683a22c750f729`. Not affiliated with Medusa.

| Source | Result |
|---|---|
| Local run (this evidence) | 26/26 tests passed; 10x screen 100/100 journey runs passed, 0 flaky; then 3 further single full-suite runs: 26/26, 26/26, 26/26 (0 flaky) |

GitHub CI and the independent review run after this commit, so their results aren't in this file. The pull request description links the CI run and the review for each revision.

This pull request adds five Playwright end-to-end tests, one per agreed customer journey. Each journey also has a **twin** test, which proves the check can catch a wrong result: a local fault proxy serves a wrong value for *that test's own* cart, customer or order. The twin then requires the same check to fail with an assertion error whose **received value** (the assertion's structured `matcherResult.actual`, not its message) is the wrong value that was served. If the check would pass anyway, fails for any other reason (timeout, navigation error, missing element, fault not served), or does not report a received value, the twin fails.

**How it runs:** Postgres 16 → Medusa v2 backend → fault proxy → Next.js storefront, all as local processes (`scripts/stack.sh up`). Seed data comes from documented Admin/Store APIs only: one USD region with no tax, Free Shipping, the system-default manual payment provider, a product at exactly **$100.00** and promotion **SAVE10** for $10 off.

**Stack boot:** 31.9s for `stack.sh up` on an already-built tree. Resident memory: Postgres 270 MB, Medusa 404 MB, fault proxy 65 MB, storefront 161 MB (total ≈ 900 MB, RSS sum; Postgres shared memory is counted per process).

**Flakiness screen (`--repeat-each=10 --retries=0`):** **100/100** journey runs passed (normal + twins), 0 flaky. Details: [10x/summary.md](10x/summary.md).

Full HTML report: [report/index.html](report/index.html) (open locally; traces open with `npx playwright show-trace <file>`).

---

## Journey 01: Sign-up

A new visitor creates an account from the storefront's "Join us" form and lands on their account page, greeted by name and signed in with the email they entered.

Card: [`journeys/01-sign-up.md`](../journeys/01-sign-up.md)

**Expected outcome:** The account page shows **"Hello Ada"** and **"Signed in as: <the email entered>"**. Shared check: `expectSignedIn(page, { firstName, email })`.

**Pass evidence:** ✅ passed (1.4s) · final screenshot: [screenshots/01-signup.png](screenshots/01-signup.png) · no trace kept (would record the typed password)

**Twin evidence:** ✅ passed (7.8s) · proof: [twins/01-signup.json](twins/01-signup.json)

- Fault, scoped to customer email `signup-twin-mxfkwujl-t9vrie@proofskiff.test`: `customer.first_name`: "Ada" → "Mallory"
- Served: **yes**, 1×. First on proxy request #2814 `GET /store/customers/me` at 2026-12-09T03:39:05.734Z
- Received value (`matcherResult.actual`): `"Hello Mallory"`
- Same check `expectSignedIn(page, { firstName: 'Ada', email })` rejected with:

```text
expect(locator).toHaveText(expected) failed
Locator:  getByText(/^Hello\b/).visible()
Expected: "Hello Ada"
Received: "Hello Mallory"
Timeout:  7000ms
```

**Doesn't cover:**

- Email verification flows, password rules, duplicate-email errors, social login.
- Proves the storefront shows the account it received from the backend. It doesn't prove anything about how Medusa stores or hashes credentials.
- No Playwright trace is kept for this journey, because a trace would record the typed password. Evidence is the final screenshot and the twin proof.

**Run locally:** `scripts/stack.sh up && npx playwright test e2e/journeys/01-signup.spec.ts`

---

## Journey 02: Find the product and add it to the cart

A shopper searches for "Field Notebook", opens the result, adds it to the cart, and the cart shows exactly one line for the $100.00 notebook.

Card: [`journeys/02-find-and-add-to-cart.md`](../journeys/02-find-and-add-to-cart.md)

**Expected outcome:** The cart table has **one** row for ProofSkiff Field Notebook with quantity **1** and a line total of **$100.00**. Shared check: `expectProductInCart(page, { title, lineTotal: '$100.00' })`.

**Pass evidence:** ✅ passed (1.4s) · final screenshot: [screenshots/02-find-and-add.png](screenshots/02-find-and-add.png) · trace: [traces/02-find-and-add.trace.zip](traces/02-find-and-add.trace.zip)

**Twin evidence:** ✅ passed (9.7s) · proof: [twins/02-find-and-add.json](twins/02-find-and-add.json)

- Fault, scoped to cart `cart_01M9CE49A8W243HKFCBQ978SJX`: `cart.items.0.total`: 100 → 99
- Served: **yes**, 2×. First on proxy request #2820 `GET /store/carts/cart_01M9CE49A8W243HKFCBQ978SJX` at 2026-12-09T03:39:06.569Z
- Checked page rendered from proxy request #2825 `GET /store/carts/cart_01M9CE49A8W243HKFCBQ978SJX` (100 → 99). The checked page was rendered from the last altered cart response served before the check (after the quantity reset to 1: line total before 100 -> after 99). firstServed (before 200) is from the quantity-2 step.
- Received value (`matcherResult.actual`): `"$100.00$99.00"` (Struck-through original_total ($100.00) followed by the served line total ($99.00); upstream LineItemPrice renders both when total < original_total.)
- Same check `expectProductInCart(page, { title, lineTotal: '$100.00' })` rejected with:

```text
expect(locator).toHaveText(expected) failed
Locator:  getByRole('row', { name: /^ProofSkiff Field Notebook\b/ }).getByRole('cell').last()
Expected: "$100.00"
Received: "$100.00$99.00"
Timeout:  7000ms
```

**Doesn't cover:**

- Search ranking, filters, other products and variants, stock levels (inventory isn't managed for this SKU).
- Proves what the cart page displays. It doesn't prove how Medusa computes line totals beyond this one product.

**Run locally:** `scripts/stack.sh up && npx playwright test e2e/journeys/02-find-and-add.spec.ts`

---

## Journey 03: Checkout with the manual test payment

A signed-in customer checks out the $100.00 notebook with a US address, free shipping and Medusa's built-in manual payment provider, and ends on the order confirmation page showing a $100.00 total.

Card: [`journeys/03-checkout.md`](../journeys/03-checkout.md)

**Expected outcome:** The confirmation page says **"Your order was placed successfully."**, shows **"Order number: N"**, and the summary's **Total** row reads **$100.00**. Shared check: `expectOrderConfirmed(page, { total: '$100.00' })`.

**Pass evidence:** ✅ passed (3.3s) · final screenshot: [screenshots/03-checkout.png](screenshots/03-checkout.png) · trace: [traces/03-checkout.trace.zip](traces/03-checkout.trace.zip)

**Twin evidence:** ✅ passed (10.7s) · proof: [twins/03-checkout.json](twins/03-checkout.json)

- Fault, scoped to customer `cus_01M9C9NW9KBM178F3YHSQXJV95`: `order.total`: 100 → 99
- Served: **yes**, 1×. First on proxy request #2857 `GET /store/orders/order_01M9CE4CZVQSCSYRQAAFYP128F` at 2026-12-09T03:39:09.286Z
- Received value (`matcherResult.actual`): `"Total$99.00"`
- Same check `expectOrderConfirmed(page, { total: '$100.00' })` rejected with:

```text
expect(locator).toHaveText(expected) failed
Locator: getByText(/^Total\s*\$[\d,]+\.\d\d$/).visible()
Expected pattern: /^Total\s*\$100\.00$/
Received string:  "Total$99.00"
Timeout: 7000ms
```

**Doesn't cover:**

- **Proves the displayed total is checked, not that a payment processor charged it.** The manual provider moves no money.
- Taxes, paid shipping, address validation, saved addresses, guest checkout, order emails.

**Run locally:** `scripts/stack.sh up && npx playwright test e2e/journeys/03-checkout.spec.ts`

---

## Journey 04: Discount code SAVE10 → $90.00

With the $100.00 notebook in the cart, entering promotion code SAVE10 takes $10 off and the cart's Total shows $90.00.

Card: [`journeys/04-discount-code.md`](../journeys/04-discount-code.md)

**Expected outcome:** The code **SAVE10** is listed as applied, a **Discount** line appears, and the **Total** row shows exactly **$90.00**. Shared check: `expectOrderTotal(page, '$90.00')`.

**Pass evidence:** ✅ passed (1.2s) · final screenshot: [screenshots/04-discount.png](screenshots/04-discount.png) · trace: [traces/04-discount.trace.zip](traces/04-discount.trace.zip)

**Twin evidence:** ✅ passed (8.2s) · proof: [twins/04-discount.json](twins/04-discount.json)

- Fault, scoped to cart `cart_01M9CE4FG6EA0S6RSA58H0S1MD`: `cart.total`: 90 → 99
- Served: **yes**, 2×. First on proxy request #2868 `POST /store/carts/cart_01M9CE4FG6EA0S6RSA58H0S1MD` at 2026-12-09T03:39:12.257Z
- Received value (`matcherResult.actual`): `"Total$99.00"`
- Same check `expectOrderTotal(page, '$90.00')` rejected with:

```text
expect(locator).toHaveText(expected) failed
Locator: getByText(/^Total\s*\$[\d,]+\.\d\d$/).visible()
Expected pattern: /^Total\s*\$90\.00$/
Received string:  "Total$99.00"
Timeout: 7000ms
```

**Doesn't cover:**

- Proves the **displayed** total after the code is checked. It doesn't prove that a payment processor charged $90.00, nor other promotion rules (expiry, usage limits, stacking, percentage codes).
- Medusa's promotion engine is exercised only for this one fixed-amount code.

**Run locally:** `scripts/stack.sh up && npx playwright test e2e/journeys/04-discount.spec.ts`

---

## Journey 05: Order history shows the placed order

After placing an order, a signed-in customer opens Account > Orders and sees that order's number in their history.

Card: [`journeys/05-order-history.md`](../journeys/05-order-history.md)

**Expected outcome:** The **Orders** page lists **#N**, where N is the order number just placed. Shared check: `expectOrderInHistory(page, N)`.

**Pass evidence:** ✅ passed (3.6s) · final screenshot: [screenshots/05-order-history.png](screenshots/05-order-history.png) · trace: [traces/05-order-history.trace.zip](traces/05-order-history.trace.zip)

**Twin evidence:** ✅ passed (13.0s) · proof: [twins/05-order-history.json](twins/05-order-history.json)

- Fault, scoped to customer `cus_01M9C9NXQABKSFCHW81HBHZZD5`: removed {"display_id":286} from `orders`
- Served: **yes**, 1×. First on proxy request #2924 `GET /store/orders` at 2026-12-09T03:39:19.710Z
- Control order #285 placed just before target order #286; the fault removes only the target.
- Received value (`matcherResult.actual`): `["#285","#281","#280","#279","#274","#268","#265","#261","#258"]`
- Same check `expectOrderInHistory(page, 286)` rejected with:

```text
expect(locator).toContainText(expected) failed
Locator: getByText(/^#\d+$/)
Timeout: 7000ms
- Expected  - 1
+ Received  + 9
  Array [
```

**Doesn't cover:**

- Order details page, pagination beyond the first 10 orders, returns, cancellations, guest-order lookup.
- Proves the storefront lists what Medusa returns for this customer. It doesn't prove fulfilment or payment status.

**Run locally:** `scripts/stack.sh up && npx playwright test e2e/journeys/05-order-history.spec.ts`

---

## Acceptance checklist

- [ ] The five journeys and their expected outcomes in `journeys/0N-*.md` match what was agreed.
- [ ] Every normal test passes against the unmodified starter: `scripts/stack.sh up && npx playwright test`.
- [ ] Every twin shows its fault was **served** and that the **same** check rejected with the wrong value as its received value (`evidence/twins/*.json`).
- [ ] The 10x screen (`--repeat-each=10 --retries=0`) shows no failures or flakes.
- [ ] The evidence contains no cookies, tokens or passwords, and the "Doesn't cover" notes are acceptable.
