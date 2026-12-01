# Backend design — Racket Point Nepal

Status: draft v1 (agreed before writing backend code). Claude Code: read this together with CLAUDE.md before any backend task. If the code and this document disagree, stop and ask.

## 1. Goals and scope

**v1 (launch):** catalog with per-size stock, cart, checkout with Cash on Delivery, order tracking for customers, order management for the admin.
**v1.1:** eSewa and Khalti payments, order emails/SMS.
**Later:** reviews, coupons, wishlist.

Non-goals for v1: guest checkout, multi-currency, marketplace sellers, loyalty points.

### Decisions (change here first, then in code)

| #   | Decision                                                                                                                                        | Why                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| D1  | Stock is per **variant** (shoe size, racket weight+grip, shuttle speed), not per product                                                        | Prevents selling sizes that are sold out                                     |
| D2  | The **cart lives in the browser** (localStorage). The server never trusts it: it re-prices and re-checks stock on every quote and at order time | No cart tables, no cart sync code; the security comes from server re-pricing |
| D3  | **Login is required to place an order** (email or phone)                                                                                        | Simpler ownership rules; customers can track orders                          |
| D4  | Prices are whole NPR integers. Totals are computed by one pure function                                                                         | One source of truth for money                                                |
| D5  | Order writes use a **transaction** via a second DB client on the `neon-serverless` driver. Reads stay on `neon-http`                            | neon-http cannot run interactive transactions; checkout needs one            |
| D6  | Payment method v1 = COD only, but the schema already has a `payments` table                                                                     | Adding eSewa/Khalti later needs no order-table change                        |
| D7  | Order status changes only through one state-machine function                                                                                    | No scattered `status = ...` updates                                          |

## 2. Modules and boundaries

Each domain has one server-only module. Modules may call modules **below** them, never above.

```
UI (pages, client components)
  └─ Server Actions / Route Handlers      thin: validate → guard → call module → map result
       └─ Domain modules (src/lib/*.ts, "server-only")
            orders.ts      placeOrder, getMyOrders, getOrderForAdmin, transitionOrder
            checkout.ts    quoteCart (re-price + stock check), used by cart page AND placeOrder
            inventory.ts   reserve/decrement/restore stock (conditional updates)
            catalog.ts     products, variants, categories (exists)
            delivery.ts    zones and fees
            payments.ts    (v1.1) initiate, verify, idempotent callbacks
              └─ Pure logic (no DB, no I/O — easiest to test)
                   pricing.ts        priceLines, totals, delivery fee application
                   order-status.ts   allowed transitions table + canTransition()
                   validators/       Zod schemas shared by forms and server
              └─ @/db (Drizzle)  db (neon-http, reads) · dbTx (neon-serverless, transactions)
```

Rules that prevent repetition:

- **Money math exists once**, in `pricing.ts`. The cart page preview and `placeOrder` both call `quoteCart`, which calls `pricing.ts`.
- **Stock changes exist once**, in `inventory.ts`.
- **Status changes exist once**, in `orders.transitionOrder` using `order-status.ts`.
- **Input shapes exist once**, in `validators/` (the checkout form and `placeOrder` import the same schema).
- **Auth checks exist once**, in `guards.ts`.

## 3. Data model

Existing: `categories`, `products`, Better Auth tables (`user`, `session`, `account`, `verification`).
Changed: `product_stock` is replaced by `product_variants`.

```mermaid
erDiagram
  categories ||--o{ products : contains
  products ||--|{ product_variants : has
  user ||--o{ addresses : has
  user ||--o{ orders : places
  delivery_zones ||--o{ orders : ships_to
  orders ||--|{ order_items : contains
  product_variants ||--o{ order_items : sold_as
  orders ||--o{ order_events : history
  orders ||--o{ payments : paid_by
```

| Table              | Key columns                                                                                                                                                                    | Constraints / notes                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `product_variants` | id, product_id, sku, options jsonb (`{size:"EU 42"}`), price nullable, stock int, sort_order, is_active                                                                        | sku unique; stock `>= 0`; price null = use product price; ON DELETE CASCADE from products       |
| `addresses`        | id, user_id, full_name, phone, province, district, city, area, landmark, is_default                                                                                            | belongs to user; ON DELETE CASCADE                                                              |
| `delivery_zones`   | id, name, fee, est_days, is_active                                                                                                                                             | e.g. "Inside Kathmandu Valley", "Outside Valley"                                                |
| `orders`           | id, order_number, user_id, zone_id, status, payment_method, payment_status, subtotal, delivery_fee, discount, total, shipping_address jsonb, note, idempotency_key, timestamps | order_number unique (`RPN-10234`); idempotency_key unique; totals `>= 0`; address is a snapshot |
| `order_items`      | id, order_id, variant_id, name_snapshot, options_snapshot, unit_price, quantity                                                                                                | quantity `> 0`; snapshots keep old orders correct                                               |
| `order_events`     | id, order_id, from_status, to_status, actor_user_id, note, created_at                                                                                                          | written by `transitionOrder` only — audit trail                                                 |
| `payments` (v1.1)  | id, order_id, provider, provider_ref, amount, status, raw jsonb, created_at                                                                                                    | (provider, provider_ref) unique → idempotent callbacks                                          |

Enums: `order_status` (pending, confirmed, packed, shipped, delivered, cancelled, returned), `payment_method` (cod, esewa, khalti), `payment_status` (unpaid, paid, failed, refunded).

## 4. Key flows

### 4.1 Quote cart (used by cart page, checkout page and placeOrder)

1. Input: `[{ variantId, quantity }]` (Zod: 1–20 lines, quantity 1–10).
2. Load variants + products in one query; drop inactive ones.
3. For each line: unit price from DB, available stock, flag `out_of_stock` / `quantity_reduced`.
4. Delivery fee from zone (if given). Totals via `pricing.ts`.
5. Output: lines with current prices, issues, subtotal, delivery fee, total. **Never** echoes a client price.

### 4.2 Place order (COD)

1. `requireUser()`; validate input (cart lines, address id or new address, zone id, idempotency key).
2. If an order with this idempotency key exists for this user → return it (double-click / retry safe).
3. `quoteCart` → if any issue, return `CART_CHANGED` with the fresh quote (UI shows what changed).
4. In **one transaction** (`dbTx`):
   - for each line: `UPDATE product_variants SET stock = stock - q WHERE id = ? AND stock >= q` → 0 rows = abort with `OUT_OF_STOCK`
   - insert order (status `pending`, totals from the quote, address snapshot)
   - insert order_items with snapshots
   - insert order_event (`null → pending`)
5. Return `{ orderNumber }`. Client clears its cart and shows the confirmation page.

### 4.3 Order status (admin)

- Allowed: pending→confirmed→packed→shipped→delivered; pending|confirmed|packed→cancelled; delivered→returned.
- `transitionOrder(orderId, to, actor)` checks `canTransition`, updates status, writes `order_events`.
- `cancelled` and `returned` restore stock through `inventory.ts`, in the same transaction.

### 4.4 Payments (v1.1)

Initiate → redirect to provider → callback route → **server-to-server verify** (amount = order total) → mark paid once (unique provider_ref). Success redirect alone never marks paid.

## 5. Errors and results

Server Actions return one shape:

```ts
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string } };
```

Error codes: `UNAUTHORIZED`, `FORBIDDEN`, `VALIDATION`, `NOT_FOUND`, `OUT_OF_STOCK`, `CART_CHANGED`, `INVALID_TRANSITION`, `INTERNAL`.
Modules throw `AppError(code, message)`; one helper (`toActionResult`) maps errors so no action writes its own try/catch logic. Unknown errors are logged and returned as `INTERNAL` with a generic message.

## 6. Testing strategy

| Layer       | Tool       | What                                                              | Database                                  | When it runs          |
| ----------- | ---------- | ----------------------------------------------------------------- | ----------------------------------------- | --------------------- |
| Unit        | Vitest     | pricing, order-status, validators, small helpers                  | none                                      | every save / every PR |
| Integration | Vitest     | domain modules: quoteCart, placeOrder, transitionOrder, ownership | Neon `test` branch, reset before each run | every PR              |
| End-to-end  | Playwright | critical journeys in a real browser                               | Neon `test` branch                        | PRs into `main`       |

Principles:

- **Write the test cases before the code** (from the tables below). A feature is done when its listed cases pass.
- Pure logic gets most tests: fast, no setup.
- Integration tests use real Postgres (no DB mocks) so constraints and transactions are actually tested.
- Every bug fixed gets a test that would have caught it.
- Test data comes from small factory helpers (`makeProduct`, `makeVariant`, `makeUser`) shared by all tests — no copy-pasted setup.

### 6.1 Required test cases

**pricing.ts (unit)**

- subtotal = Σ unit_price × quantity
- variant price overrides product price; null falls back
- delivery fee added once; total never negative
- empty cart → subtotal 0

**order-status.ts (unit)**

- every allowed transition returns true; every other pair returns false
- delivered → cancelled is rejected

**validators (unit)**

- checkout schema rejects: missing phone, invalid Nepali phone format, quantity 0, quantity > 10, unknown extra fields, > 20 lines

**quoteCart (integration)**

- returns DB price even when the client sends a different price
- flags out-of-stock and reduced-quantity lines
- ignores inactive variants/products

**placeOrder (integration)**

- happy path: order + items + event created, stock decremented, totals match quote
- logged-out user → UNAUTHORIZED
- tampered price in input has no effect
- stock 1, quantity 2 → OUT_OF_STOCK, no order, stock unchanged
- two concurrent orders for the last item → exactly one succeeds, stock ends at 0
- same idempotency key twice → one order
- using another user's address id → FORBIDDEN / NOT_FOUND
- any failure mid-way → nothing written (transaction rolled back)

**transitionOrder (integration)**

- valid transition writes order_event with actor
- invalid transition → INVALID_TRANSITION, nothing changes
- cancel restores stock exactly once
- non-admin → FORBIDDEN

**Customer reads (integration)**

- getMyOrders returns only the caller's orders
- getOrder with another user's order id → NOT_FOUND

**E2E (Playwright)**

- sign up → add shoe size → checkout COD → confirmation shows order number
- sold-out size cannot be added to the cart
- admin confirms → customer sees "Confirmed" in order history

## 7. Definition of done (every backend feature)

- [ ] Matches this document (or this document was updated first)
- [ ] Listed test cases written and passing
- [ ] `npm run lint`, `npm run typecheck`, `npm run build` pass
- [ ] No new duplication: money in pricing.ts, stock in inventory.ts, status in transitionOrder, inputs in validators/
- [ ] `/security-review` run, findings fixed
- [ ] Checked manually on local, then on the Vercel preview

## 8. Build order

| #   | Branch                    | Delivers                                                                                                | Depends on |
| --- | ------------------------- | ------------------------------------------------------------------------------------------------------- | ---------- |
| 0   | `feature/test-setup`      | Vitest (unit + integration config), Neon `test` branch reset script, factories, Playwright, CI workflow | —          |
| 1   | `feature/foundation`      | `errors.ts`, `ActionResult` + `toActionResult`, `guards.ts`, `dbTx` client                              | 0          |
| 2   | `feature/variants`        | `product_variants` migration, seed update, catalog mapping, size picker shows sold-out                  | 1          |
| 3   | `feature/pricing-quote`   | `pricing.ts`, `quoteCart`, cart/checkout pages show server quote                                        | 2          |
| 4   | `feature/addresses-zones` | addresses + delivery_zones tables, address book in checkout                                             | 1          |
| 5   | `feature/place-order`     | orders, order_items, order_events, `placeOrder`, confirmation page                                      | 3, 4       |
| 6   | `feature/my-orders`       | customer order history and detail                                                                       | 5          |
| 7   | `feature/admin-orders`    | admin list/detail, `transitionOrder`, stock restore                                                     | 5          |
| 8   | `feature/payments` (v1.1) | eSewa, Khalti, payments table, verification                                                             | 5          |
