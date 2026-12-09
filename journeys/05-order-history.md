# Journey 5: Order history shows the placed order

**Summary:** After placing an order, a signed-in customer opens Account > Orders and sees that order's number in their history.

## Goal
Customers can find the orders they've placed.

## Test data
- Signed-in seeded customer, one per test worker, so parallel runs never share a history
- One new order placed in the test via Journey 3's checkout ($100.00, manual payment)

## Steps
1. Place an order (Journey 3 steps) and note the order number on the confirmation page.
2. Open `/us/account/orders`.

## Agreed expected outcome
The **Orders** page lists **#N**, where N is the order number just placed.
Shared check: `expectOrderInHistory(page, N)`.

## What the twin proves
After placing the order, the twin registers a fault scoped to *its own* customer id. The fault applies only to `GET /store/orders` and drops the new order from the list, so older orders still show. The twin asserts the proxy served the altered list, and that the **same** check throws an assertion error naming the missing order number **#N**. This proves the check looks for this specific order, not just "some order is listed".

## Out of scope
- Order details page, pagination beyond the first 10 orders, returns, cancellations, guest-order lookup.
- Proves the storefront lists what Medusa returns for this customer. It doesn't prove fulfilment or payment status.
