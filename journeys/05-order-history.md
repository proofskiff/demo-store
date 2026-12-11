# Journey 5: Order history shows the placed order

**Summary:** After placing an order, a signed-in customer opens Account > Orders and sees that order's number in their history.

## Goal
Customers can find the orders they've placed.

## Test data
- Signed-in seeded customer, one per test worker, so parallel runs never share a history
- Normal test: one new order placed in the test via Journey 3's checkout ($100.00, manual payment)
- Twin: **two** orders for the same customer, placed back to back the same way: first a **control order #C**, then the **target order #N**. History is newest first, so #N then #C top the first page and pagination can't hide the control.

## Steps
1. Place an order (Journey 3 steps) and note the order number on the confirmation page.
2. Open `/us/account/orders`.

## Agreed expected outcome
The **Orders** page lists **#N**, where N is the order number just placed.
Shared check: `expectOrderInHistory(page, N)`.

## What the twin proves
The twin places a control order #C, then the target order #N. It then registers a fault scoped to *its own* customer id. The fault applies only to `GET /store/orders` and drops **only** #N from the list, so #C and older orders still show. The twin asserts the proxy served the altered list and that the **same** check throws an assertion error. It then judges the check's **received value**, the list of order numbers the page showed (`matcherResult.actual` of a `toContainText` locator assertion), not the error message. The twin passes only if that list is **non-empty**, **contains #C** and **does not contain #N**. An empty or broken history page can't pass the twin, and neither can a page that still shows #N. This proves the check looks for this specific order, not just "some order is listed".

The check is a web-first locator assertion (`expect(orderNumbers).toContainText([/^#N$/])`) rather than `expect.poll(...).toContain(...)`. Generic matchers like `toContain` don't report a received value in `matcherResult`.

## Out of scope
- Order details page, pagination beyond the first 10 orders, returns, cancellations, guest-order lookup.
- Proves the storefront lists what Medusa returns for this customer. It doesn't prove fulfilment or payment status.
