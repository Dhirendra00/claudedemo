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
| D2  | The cart is stored in the database (`cart_items`) for signed-in users and synced from the browser cart on login. The cart only stores what the customer picked (item and quantity). It is never trusted for prices or stock: `quoteCart` and `placeOrder` always re-read prices and stock from the database | A signed-in bag survives sign-out and other devices; the security comes from server re-pricing |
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
            orders.ts      placeOrder, getMyOrders, getOrderForAdmin, transitionOrder (DB writes only)
            checkout.ts    quoteCart (re-price + stock check), used by cart page AND placeOrder
            inventory.ts   reserve/decrement/restore stock (conditional updates)
            catalog.ts     products, variants, categories (exists)
            cart.ts        getCart, addItem, setItemQuantity, removeItem, mergeGuestCart (exists)
            delivery.ts    zones and fees
            payments.ts    (v1.1) initiate, verify, idempotent callbacks
              └─ Pure logic (no DB, no I/O — easiest to test)
                   pricing.ts        priceLines, totals, delivery fee application
                   order-status.ts   allowed transitions table + canTransition()
                   order-plan.ts     planOrder(): totals, stock decrements, rows to insert
                   validators/       Zod schemas shared by forms and server
              └─ @/db (Drizzle)  db (neon-http, reads) · dbTx (neon-serverless, transactions)
```

Rules that prevent repetition:

- **Money math exists once**, in `pricing.ts`. The cart page preview and `placeOrder` both call `quoteCart`, which calls `pricing.ts`.
- **Stock changes exist once**, in `inventory.ts`.
- **Status changes exist once**, in `orders.transitionOrder` using `order-status.ts`.
- **Input shapes exist once**, in `validators/` (the checkout form and `placeOrder` import the same schema).
- **Auth checks exist once**, in `guards.ts`.
- **Cart ownership:** every `cart_items` query in `cart.ts` filters by the user id from the session (`requireUser()` in the Server Action). No cart input carries a user id or a cart row id; lines are addressed by product slug and option.

## 3. Data model

Existing: `categories`, `products`, `cart_items`, Better Auth tables (`user`, `session`, `account`, `verification`).
Changed: `product_stock` is replaced by `product_variants`.

```mermaid
erDiagram
  categories ||--o{ products : contains
  products ||--|{ product_variants : has
  user ||--o{ cart_items : has
  products ||--o{ cart_items : picked_as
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
| `cart_items`       | id, user_id, product_id, option_value (grip/shoe size, `""` when none), quantity, timestamps                                                                                   | exists (migration 0003); unique (user_id, product_id, option_value); quantity 1–10; ON DELETE CASCADE from user and products; no prices stored |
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
4. `planOrder(quote, input)` (pure) builds the order rows and stock decrements.
5. In **one transaction** (`dbTx`):
   - for each line: `UPDATE product_variants SET stock = stock - q WHERE id = ? AND stock >= q` → 0 rows = abort with `OUT_OF_STOCK`
   - insert order (status `pending`, totals from the quote, address snapshot)
   - insert order_items with snapshots
   - insert order_event (`null → pending`)
   - delete the ordered lines from the user's `cart_items`
6. Return `{ orderNumber }`. The client reloads its cart and shows the confirmation page.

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

There is **one database** (the main Neon database), used by local development and the beta site. There is no separate test database. So:

- **Automated tests never connect to the database.** Any test that imports `@/db` fails on purpose (guard in the Vitest setup).
- **Database behaviour is checked by hand** with the manual checklists below, on the local site, before each push.
- No script ever resets, truncates or seeds over the database as part of testing.

| Layer             | Tool                                   | What                                                             | Database                                    | When it runs                                         |
| ----------------- | -------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------- |
| Unit              | Vitest                                 | pricing, order-status, validators, order planning, small helpers | none                                        | pre-push hook + every push to main (CI)              |
| Smoke (read-only) | Playwright                             | pages load: homepage, a product page, cart, checkout page        | reads only, never writes                    | before a push that changes pages                     |
| Manual checks     | you, in the browser and Drizzle Studio | the database checklists in 6.2                                   | main database, with clearly named test data | before pushing a feature that writes to the database |

Principles:

- **Write the test cases before the code** (from the tables below). A feature is done when its listed cases pass.
- **Keep decisions in pure functions so they can be unit tested.** Modules split "decide" from "write": e.g. `planOrder(quote, input)` (pure: validates, computes totals, lists stock decrements, builds order rows) is unit tested; `placeOrder` only loads data, calls `planOrder`, and runs the writes in one transaction. The same for `canTransition` / `transitionOrder`.
- Every bug fixed gets a unit test that would have caught it, or a line in the manual checklist if it can only be seen in the database.
- Test data comes from small factory helpers that build plain objects in memory (`makeProduct`, `makeVariant`, `makeQuote`) shared by all tests — no copy-pasted setup, and nothing written to the database.
- Manual test data in the main database uses an obvious name (`TEST — delete me`, test emails like `test+1@…`) and is deleted after checking, so it never shows on beta for long.
- Automated database tests are **postponed**. Revisit before launch: adding a Neon `test` branch would let the 6.2 checks run automatically.

### 6.1 Required test cases

**pricing.ts (unit)**

- subtotal = Σ unit_price × quantity
- variant price overrides product price; null falls back
- delivery fee added once; total never negative
- empty cart → subtotal 0

**Cart sync (unit, pure parts of cart.ts)**

- `combineLines`: duplicate product + option lines in the browser cart add their quantities; other lines stay separate (exists)
- `itemLimit`: limit = stock capped at the per-order maximum (10); sold out, unknown option, or an option on a product without options are refused (exists)
- merging into the account cart: account quantity + browser quantity is capped at the limit, and a line already at the limit is not written. Today this step sits inside `mergeGuestCart` (needs the DB); extract it as a pure function and test it the next time `cart.ts` changes (step 2)

**order-status.ts (unit)**

- every allowed transition returns true; every other pair returns false
- delivered → cancelled is rejected

**validators (unit)**

- checkout schema rejects: missing phone, invalid Nepali phone format, quantity 0, quantity > 10, unknown extra fields, > 20 lines

**Quote logic (unit, on in-memory rows)**

- uses the variant/product price from the loaded rows, never a price from the client input
- flags out-of-stock and reduced-quantity lines
- ignores inactive variants/products

**planOrder (unit)**

- happy path: totals match the quote; one stock decrement per line; order and item rows built with snapshots
- tampered price in input has no effect
- stock 1, quantity 2 → OUT_OF_STOCK, nothing planned
- address belonging to another user → FORBIDDEN / NOT_FOUND
- missing or invalid idempotency key → VALIDATION

**Guards (unit, with the session lookup stubbed)**

- no session → UNAUTHORIZED; non-admin on an admin action → FORBIDDEN

**Smoke (Playwright, read-only)**

- homepage, a product page, cart and checkout pages load with no console errors
- a sold-out size is shown as unavailable on the product page

### 6.2 Manual database checklists (local site, main database)

Run the checklist for a feature before pushing it. Use test accounts and clearly named test data, and delete it afterwards.

**Cart (exists; re-check after any change to cart.ts)**

- [ ] Signed in as user A, add items; sign in as user B in another browser → B sees only B's bag
- [ ] As user B, call the cart Server Actions with A's product and option (DevTools) → only B's rows change in Drizzle Studio; A's rows are unchanged
- [ ] Sign out → the bag shows empty; sign back in → the account bag returns

**Variants (step 2)**

- [ ] Every product still shows on the site; sizes list correctly
- [ ] Setting a size's stock to 0 in Drizzle Studio shows it as sold out

**Place order (step 5)**

- [ ] Signed in: place a COD order → order, items and one order_event exist in Drizzle Studio; stock went down by the right amount; totals match the cart
- [ ] Signed out: placing an order is refused
- [ ] Edit the price in the request (DevTools) → the order still uses the database price
- [ ] Ask for more than the stock → refused, stock unchanged, no order created
- [ ] Double-click "Place order" → only one order
- [ ] Two browsers buy the last item at the same moment → only one succeeds, stock ends at 0

**Orders (steps 6–7)**

- [ ] Customer sees only their own orders; another order's URL → not found
- [ ] Admin confirms → customer sees "Confirmed"; an order_event records who did it
- [ ] An invalid jump (e.g. delivered → pending) is refused
- [ ] Cancel restores stock exactly once (cancel twice → second refused)
- [ ] Non-admin cannot reach admin actions

## 7. Definition of done (every backend feature)

- [ ] Matches this document (or this document was updated first)
- [ ] Listed unit test cases written and passing
- [ ] Manual checklist in 6.2 done on the local site (if the feature writes to the database), test data deleted afterwards
- [ ] Migration SQL read before `db:migrate` (the database is shared with beta)
- [ ] `npm run lint`, `npm run typecheck`, `npm run build` pass
- [ ] No new duplication: money in pricing.ts, stock in inventory.ts, status in transitionOrder, inputs in validators/
- [ ] `/security-review` run, findings fixed
- [ ] Checked manually on local, then on the Vercel preview

## 8. Build order

Work happens directly on `main`, one step at a time, in small commits. Mark a step ✅ when its definition of done is met.

| #   | Step              | Delivers                                                                                                                                                                | Depends on |
| --- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 0   | `test-setup`      | Vitest (unit only, with a guard that fails any test importing `@/db`), in-memory factories, read-only Playwright smoke test, pre-push hook, CI workflow on push to main | —          |
| 1   | `foundation`      | `errors.ts`, `ActionResult` + `toActionResult`, `guards.ts`, `dbTx` client                                                                                              | 0          |
| 2   | `variants`        | `product_variants` migration, seed update, catalog mapping, size picker shows sold-out. `cart_items` moves to referencing a variant (size): the migration either carries existing cart rows over (match product + option_value to a variant) or deletes them safely, never leaving rows that point at nothing | 1          |
| 3   | `pricing-quote`   | `pricing.ts`, `quoteCart`, cart/checkout pages show server quote                                                                                                        | 2          |
| 4   | `addresses-zones` | addresses + delivery_zones tables, address book in checkout                                                                                                             | 1          |
| 5   | `place-order`     | orders, order_items, order_events, `placeOrder`, confirmation page                                                                                                      | 3, 4       |
| 6   | `my-orders`       | customer order history and detail                                                                                                                                       | 5          |
| 7   | `admin-orders`    | admin list/detail, `transitionOrder`, stock restore                                                                                                                     | 5          |
| 8   | `payments` (v1.1) | eSewa, Khalti, payments table, verification                                                                                                                             | 5          |
