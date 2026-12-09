# Journey 2: Find the product and add it to the cart

**Summary:** A shopper searches for "Field Notebook", opens the result, adds it to the cart, and the cart shows exactly one line for the $100.00 notebook.

## Goal
Shoppers can find the product with the storefront's search and put it in their cart.

## Test data
- Product **ProofSkiff Field Notebook**, one variant, priced at exactly **$100.00** (USD, seeded)
- Search term `Field Notebook`
- Guest shopper (no login)

## Steps
1. Open `/us/search` and search for `Field Notebook`.
2. Click the **ProofSkiff Field Notebook** result.
3. Click **Add to cart**. The header shows **Cart (1)**.
4. Open the cart.

## Agreed expected outcome
The cart table has **one** row for ProofSkiff Field Notebook with quantity **1** and a line total of **$100.00**.
Shared check: `expectProductInCart(page, { title, lineTotal: '$100.00' })`.

## What the twin proves
After adding the item, the twin registers a fault scoped to *its own* cart id, setting `cart.items.0.total = 99`. It changes the quantity to 2 and back to 1, which is a normal cart update and makes the storefront refetch the cart, then reloads the page. It asserts the proxy served the altered cart and that the **same** check throws an assertion error whose **received value** (`matcherResult.actual`, not the message) is `"$100.00$99.00"`. This proves the line total shown to the shopper is checked, not just that a row exists.

**Which response the check read.** The fault is first served while the quantity is still 2, so the proof's `served.firstServed` shows `before 200 → after 99`. That render isn't the one the check reads. The checked page is rendered from the latest altered response, served after the quantity is reset to 1 (`before 100 → after 99`). The proof records it as `checkedRenderFrom`: the fault's last served response, captured right before the check runs.

**Why the received text is `"$100.00$99.00"`.** The cart's total cell renders the starter's `LineItemPrice` component (`apps/storefront/src/modules/common/components/line-item-price/index.tsx`, used with `style="tight"` from `modules/cart/components/item`). When the line's `total` is lower than its `original_total`, it shows the original price **struck through** (`line-through`, here `$100.00`, from the unaltered `original_total`) beside the new line total (`$99.00`). In the `tight` style there's no "Original:" label and no percentage. The cell's text is therefore the two amounts run together. The twin's pattern `/^\$100\.00\$99\.00$/` requires exactly that: the struck-through original, followed by the served wrong line total.

## Out of scope
- Search ranking, filters, other products and variants, stock levels (inventory isn't managed for this SKU).
- Proves what the cart page displays. It doesn't prove how Medusa computes line totals beyond this one product.
