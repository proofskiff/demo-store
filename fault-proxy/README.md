# Fault proxy (demo fixture)

> **This is a test fixture for ProofSkiff's disposable local demo stack only.**
> It is **not** a header-triggered switch to put on a client's shared staging, and must never be deployed in front of a real backend. It trusts anyone who can reach its control port, decodes JWTs without verifying them (only to pick a fault), and rewrites responses on request.

A small dependency-free Node HTTP proxy (`server.mjs`, Node built-ins only), sitting **between the Next.js storefront server and the Medusa backend**. The storefront's `NEXT_PUBLIC_MEDUSA_BACKEND_URL` points at it. The storefront fetches carts, customers and orders **server-side**, so Playwright's `page.route()` could not change what it renders. Altering the backend's JSON response is the only way to make the real page show a wrong value.

```
browser ──> Next.js storefront (:8000) ──> fault proxy (:9100) ──> Medusa (:9000)
tests ──> control API (:9101)
```

Everything passes through unchanged unless a registered fault matches.

## Control API (127.0.0.1:9101)

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/faults` | Register a fault and return it, including its `id` |
| `GET` | `/faults/served?id=…` | Report whether, when and on which request the altered value was served |
| `GET` | `/faults` | List faults |
| `DELETE` | `/faults[?id=…]` | Delete one fault, or all of them |
| `GET` | `/health` | Liveness |

A fault needs **exactly one scope**, so parallel tests can't interfere:

- `cartId`: responses whose body has `cart.id === cartId`
- `orderId`: responses whose body has `order.id === orderId`
- `customerId`: requests whose bearer token's `actor_id` is this customer
- `customerEmail`: responses whose body has `customer.email` equal to this (used for sign-up, where the id isn't known yet)

It also needs exactly one change:

- `"path": "cart.total", "value": 99` sets a value at a dot path (the path must already exist)
- `"path": "orders", "removeWhere": { "display_id": 12 }` drops matching array elements (and decrements `count`)

Optional filters: `method` (e.g. `"GET"`) and `urlIncludes` (a substring of the request URL).

```bash
curl -s -X POST 127.0.0.1:9101/faults -d '{"cartId":"cart_01…","path":"cart.total","value":99}'
curl -s "127.0.0.1:9101/faults/served?id=<id>"
# {"served":true,"servedCount":1,"firstServed":{"request":148,"method":"GET","url":"/store/carts/cart_01…","before":90,"after":99}, …}
curl -s -X DELETE 127.0.0.1:9101/faults
```

## Which fields the storefront renders (worked out from the starter's source)

- Cart and checkout summary (`modules/common/components/cart-totals`): `total`, `item_subtotal`, `shipping_subtotal`, `discount_subtotal` and `tax_total`, formatted with `Intl.NumberFormat(..., {style: "currency"})` **without dividing**. So Medusa v2 amounts are **major units**: `total: 90` renders as **$90.00**. This was confirmed against the seeded cart (`item_subtotal 100`, `discount_subtotal 10`, `total 90`).
- Cart line total (`common/components/line-item-price`): `items[].total` (and `original_total` for the struck-through price).
- Order confirmation: the same `cart-totals` component, fed by `GET /store/orders/:id`.
- Order history (`account/components/order-card`): `orders[].display_id` (shown as `#N`) and `orders[].total`, from `GET /store/orders`.
- Account overview: `customer.first_name` ("Hello …") and `customer.email`, from `GET /store/customers/me`.

## Caching note

The storefront caches these fetches in Next's data cache, keyed by per-visitor tags that are revalidated on mutations. So a fault must be registered **before** the request that fills the cache: before applying a promo code, changing a quantity, placing an order or signing up. Every twin then asserts the fault was actually served.

## Configuration

`FAULT_PROXY_UPSTREAM` (default `http://127.0.0.1:9000`), `FAULT_PROXY_PORT` (9100), `FAULT_PROXY_CONTROL_PORT` (9101) and `FAULT_PROXY_HOST` (127.0.0.1).
