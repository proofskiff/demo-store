# Admin portal flow (synthetic data)

`admin-order-inventory.spec.ts` drives the Medusa admin UI through one multi-step flow and records a full-page 1440 px screenshot and a pass/fail result for each step.

| # | Step | Assertions |
|---|---|---|
| 1 | Sign in | URL leaves `/login`; the Orders link and the signed-in email are visible |
| 2 | Find the recent order | the list has the new order's row showing Not fulfilled and $ 100.00 USD; its detail page shows the SKU and 1x |
| 3 | Edit the order, quantity 1 to 2 | the edit panel shows a new total of $ 200.00 USD; after confirming (and force-confirming, since the price went up) the order shows 2x and Order Total $200.00 |
| 4 | Adjust inventory for `PS-NOTEBOOK-STD`, 50 to 45 | the location quantity dialog saves; the item header shows In stock 45 across 1 locations |
| 5 | Verify after reload | the order page shows 2x and $200.00; the inventory page shows 45 in the header and the location row; the Admin API reports stocked quantity 45 |
| 6 | Sign out | after logout, `/app/orders` and `/app/inventory` both redirect to `/app/login` |

Setup that is not a flow step: the seeded notebook does not track stock, so the spec gives it an inventory item (50 units) through the Admin API, resets it to 50 on every run, and places the order through the storefront as a seeded synthetic shopper.

## Run it

```bash
BACKEND_NODE_ENV=development scripts/stack.sh up   # see note below
npx playwright test --project=admin
```

Output goes to `test-results/admin-flow/` (override with `ADMIN_FLOW_OUT`): `01-signed-in.png` to `06-signed-out.png` and `results.json` (step, name, status, screenshot, assertions).

`BACKEND_NODE_ENV=development` is needed for the admin sign-in: with the default `production` the backend marks its session cookie secure, so a browser on plain `http://localhost` drops it and the login page loops. The storefront journeys do not need it.

Honesty notes: the order edit raises the total, so Medusa cancels the original $100 authorization and leaves $200 outstanding (the manual payment provider moves no money). Reserved stock stayed 0 before and after, and the flow makes no claim about reservations.
