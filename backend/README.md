# Ahia backend

Student marketplace API. Node 20+, Express, MySQL 8, ES modules.
Database schema: `migrations/001_initial_schema.sql` (+ `002_auth_tokens.sql`).

## Run
```bash
npm install
cp .env.example .env     # fill DB_*, JWT_ACCESS_SECRET, DATA_ENCRYPTION_KEY (see comments in the file)
npm run migrate          # creates the database and applies migrations/*.sql in order
npm run seed             # SAMPLE universities + categories + pickup points: edit scripts/seed.js first
npm run create-admin -- you@example.com 'StrongPassw0rd'
npm run dev
```

## Layout
```
src/
  config/        env (zod-validated), db (pool, withTransaction with deadlock retry), logger (winston, daily files in logs/)
  routes/        URL -> middleware -> controller
  controllers/   HTTP only
  services/      business rules: auth, orders, payments, refunds, payouts, release, messaging, ...
  repositories/  ALL SQL lives here; take an optional transaction connection
  providers/     paystack, xaman, xrpl (ledger verification), rates (XRP price)
  validators/    zod schemas
  middlewares/   auth guards, validate, upload, errors, rate limits, request log
  jobs/          scheduler: release due orders, expire unpaid orders (every 60s)
migrations/  scripts/  tests/  logs/  uploads/
```

## The money flow
1. Buyer checks out (cart -> `orders` + one `seller_orders` per seller). Stock is reserved for 30 min (5 min for an XRP quote).
2. Pays in **NGN via Paystack** or **XRP via Xaman**. The server never trusts the client: it re-verifies with Paystack, or checks the transaction on the XRPL
   (validated, `tesSUCCESS`, our address, our destination tag = order id, `delivered_amount` >= quote).
3. Paid -> seller's share (95%) sits in `ledger_entries` as **pending** (shown as pending NGN / CAD / XRP). The 5% fee is recorded beside it. Seller is paid in the currency the buyer paid in.
4. Seller marks shipped/delivered. Delivered sets a 7-day auto-release. The buyer confirming receipt shortens it to a 3-day refund window.
5. Release job: past `release_at` and no open refund -> **available**. If the buyer never confirmed, they get an account flag.
6. Seller requests a payout of the available balance to a saved bank account / XRP address. An admin sends it and marks it paid (or failed, which returns the funds).
A refund request freezes the payout; an admin approves (buyer refunded, seller money reversed) or rejects (seller released).

## Documentation
**`docs/API.md`** is the full API reference: every route, request body, response example, status lifecycle, error code and a frontend integration guide.
Response examples are real responses recorded by the test suite, so they cannot drift from the code. After changing an endpoint:
```bash
npm run docs:record   # re-runs the e2e test against a running server (mock payments) and saves docs/samples.json
npm run docs          # rebuilds docs/API.md  (descriptions live in docs/generator/meta.mjs)
```

## API summary (`/api/v1`), responses are `{ success, data }` or `{ success:false, error:{code,message,details?} }`
| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register` `login` `refresh` `logout` `logout-all` `verify-email` `resend-verification` `forgot-password` `reset-password`, `GET /auth/me` |
| Profile | `GET/PATCH /users/me`, `POST /users/me/avatar`, `POST /users/me/change-password` |
| Campus | `GET /universities`, `GET /pickup-points` |
| KYC | `POST /kyc` (multipart: idType, idNumber, idFile, selfie?), `GET /kyc/status` |
| Catalog | `GET /categories`, `GET /products` (guests: all universities; logged in: own only), `GET /products/:id`, `GET /products/mine`, `POST/PATCH/DELETE /products` (KYC required), `POST /products/:id/images`, `DELETE /products/:id/images/:imageId` |
| Reviews | `GET/POST /products/:id/reviews` |
| Cart | `GET /cart`, `POST /cart/items`, `PATCH/DELETE /cart/items/:productId`, `DELETE /cart` |
| Wishlist | `GET /wishlist`, `POST/DELETE /wishlist/:productId` |
| Orders (buyer) | `POST /orders/checkout` `{paymentMethod:'fiat'|'xrp', pickupPointId?}`, `GET /orders`, `GET /orders/:id`, `GET /orders/:id/payment` (poll after paying), `POST /orders/:id/cancel`, `POST /orders/seller-orders/:id/confirm`, `POST /orders/seller-orders/:id/refund` |
| Seller | `GET /seller/summary` (pending / available balances per currency + pending sales), `GET /seller/orders`, `POST /seller/orders/:id/ship` `deliver` |
| XRP wallet | `GET /wallets`, `POST /wallets/xaman/connect`, `GET /wallets/xaman/connect/:uuid` |
| Payouts | `GET/POST /payouts/accounts`, `POST /payouts/accounts/:id/default`, `GET/POST /payouts` |
| Messaging | `GET/POST /conversations`, `GET/POST /conversations/:id/messages`, `GET /conversations/unread-count` |
| Other | `GET /notifications`, `POST /notifications/read`, `POST /reports` |
| Webhook | `POST /webhooks/paystack` (HMAC-verified) |
| Admin | `/admin/kyc*`, `/admin/refunds*`, `/admin/payouts*`, `/admin/categories`, `/admin/universities`, `/admin/pickup-points`, `/admin/products/:id`, `/admin/reports`, `/admin/flags`, `/admin/users` |

## Tests
`PAYMENTS_MOCK=true` swaps Paystack/Xaman/XRPL for in-memory fakes and adds `/api/v1/dev/*` helpers (it is refused when `NODE_ENV=production`).
```bash
# .env: PAYMENTS_MOCK=true, JOBS_ENABLED=false, PAYSTACK_SECRET_KEY=sk_test_localsecret
npm run migrate && npm run seed && npm run create-admin -- admin@t.com 'Passw0rdX' && npm run dev   # terminal 1
npm run test:e2e                                                                                     # terminal 2 (use a throwaway database!)
```
210 checks covering every endpoint and the flows above, including a two-buyer race for the last unit.

## Before production
- Test Paystack, Xaman and XRPL against their **sandboxes/testnet**. They are written to the providers' documented APIs but only the mock path has been exercised.
- CAD card payments are not implemented (Paystack does not do CAD); CAD campuses can pay with XRP. Add a Stripe provider in `src/providers`.
- NGN/XRP payouts and XRP refunds are executed by an admin, then recorded in the app. Automating them means holding keys or using Paystack Transfers; do that deliberately.
- Uploads are on local disk (`uploads/`). Move to S3/R2 and put KYC files in a private bucket.
- Email is a stub (`mailService`) that logs links in development. Plug in a provider.
- Jobs run in-process: run a single API instance, or move `src/jobs` to a worker.
- Approved refunds do not return stock to the listing (the item may come back damaged); change `refundService.approve` if you want that.
- Messaging is REST + polling. Add Socket.IO/SSE on top of `messageService.send` when you want live chat.
