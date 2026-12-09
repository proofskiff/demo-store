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
After adding the item, the twin registers a fault scoped to *its own* cart id, setting `cart.items.0.total = 99`. It changes the quantity to 2 and back to 1, which is a normal cart update and makes the storefront refetch the cart, then reloads the page. It asserts the proxy served the altered cart, and that the **same** check throws an assertion error naming **$99.00**. This proves the line total shown to the shopper is checked, not just that a row exists.

## Out of scope
- Search ranking, filters, other products and variants, stock levels (inventory isn't managed for this SKU).
- Proves what the cart page displays. It doesn't prove how Medusa computes line totals beyond this one product.
