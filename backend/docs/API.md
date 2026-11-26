# Ahia API Reference

REST + JSON API for the Ahia student marketplace. This reference was generated from the running API: **every response example below is a real response captured by the end-to-end test suite**, not hand-written.

**Base URL:** `{API_URL}/api/v1` (local: `http://localhost:4000/api/v1`)
Public product and avatar images are served from `{API_URL}/uploads/...`.

## Contents

1. [Getting started](#1-getting-started)
2. [Conventions](#2-conventions)
3. [Statuses and lifecycle](#3-statuses-and-lifecycle)
4. [Integration guide](#4-integration-guide)
5. [Endpoint reference](#5-endpoint-reference)
   - [Auth](#auth)
   - [Profile](#profile)
   - [Campus data](#campus-data)
   - [KYC (ID verification)](#kyc-id-verification)
   - [Products](#products)
   - [Reviews](#reviews)
   - [Cart and wishlist](#cart-and-wishlist)
   - [Checkout and orders (buyer)](#checkout-and-orders-buyer)
   - [Seller dashboard and fulfilment](#seller-dashboard-and-fulfilment)
   - [XRP wallets (Xaman)](#xrp-wallets-xaman)
   - [Payout accounts and payouts](#payout-accounts-and-payouts)
   - [Messaging](#messaging)
   - [Notifications and reports](#notifications-and-reports)
   - [Webhooks](#webhooks)
   - [Admin](#admin)
   - [Testing helpers (mock mode only)](#testing-helpers-mock-mode-only)
6. [Error codes](#6-error-codes)

---

## 1. Getting started

### Authentication
1. `POST /auth/register` or `POST /auth/login` returns an **access token** (JWT, valid 15 minutes) in the JSON body and sets a **refresh token** in an httpOnly cookie (`ahia_rt`).
2. Send the access token on every protected request: `Authorization: Bearer <accessToken>`.
3. When a request fails with `401` and `error.code === "TOKEN_EXPIRED"`, call `POST /auth/refresh` (cookie only, no body) to get a new access token, then retry once.

Browser requests that touch the cookie (`/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout`) need `credentials: 'include'`, and the API's CORS origin must equal your site (`CLIENT_URL`). If the site and API are on different registrable domains, set `COOKIE_SAMESITE=none` on the API (HTTPS required).

> **Important: refresh only once at a time.** Refresh tokens rotate and are single-use. If two requests refresh at the same moment, the second one replays an already-used token and the server treats it as theft (`REFRESH_REUSED`), logging the user out everywhere. Share one in-flight refresh promise across all callers.

```js
let accessToken = null;
let refreshing = null;

async function refresh() {
  refreshing ??= fetch(`${API}/api/v1/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then(async (r) => { if (!r.ok) throw new Error('logged out'); accessToken = (await r.json()).data.accessToken; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function api(path, { json, body, ...opts } = {}) {
  const send = () => fetch(`${API}/api/v1${path}`, {
    ...opts,
    credentials: 'include',
    headers: {
      ...(json && { 'Content-Type': 'application/json' }),           // do NOT set Content-Type for FormData
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
    },
    body: json ? JSON.stringify(json) : body,
  });
  let res = await send();
  if (res.status === 401 && (await res.clone().json()).error?.code === 'TOKEN_EXPIRED') {
    await refresh();            // throws if the session is gone: send the user to /login
    res = await send();
  }
  return res.json();
}
```

### Roles and guards
| Label used below | Meaning |
|---|---|
| Public | No token needed. |
| Optional token | Works for guests; behaves differently when a valid token is sent (product browsing). A present-but-expired token still returns `401 TOKEN_EXPIRED` so you know to refresh. |
| User | Valid access token, account active. |
| User with verified email | Also needs `email_verified_at` (otherwise `403 EMAIL_NOT_VERIFIED`). |
| Seller | Verified email **and** `kyc_status = "approved"` (otherwise `403 KYC_REQUIRED`). |
| Admin | `role = "admin"`. |

---

## 2. Conventions

### Response envelope
Success:
```json
{ "success": true, "data": { ... } }
```
Failure (always this shape, with the right HTTP status):
```json
{ "success": false, "error": { "code": "SOME_CODE", "message": "Human readable text", "details": [ ... ] } }
```
Branch on `error.code` (stable), not on `message` (may be reworded). `details` only appears for validation errors:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "details": [
      {
        "path": "price",
        "message": "Price can have at most 2 decimal places"
      }
    ]
  }
}
```

### Naming
Records that come straight from the database use **snake_case** (`price_minor`, `seller_id`, `created_at`). Computed views use **camelCase** (the cart, `GET /seller/summary`, payout accounts, the `payment` object returned by checkout). Check the example for each endpoint.

### IDs and dates
All ids are integers (JSON numbers). Dates are ISO 8601 strings in UTC (`2026-10-21T21:18:31.000Z`). Nullable fields are `null`, never omitted.

### Money
Every amount is an **integer in minor units**, never a decimal. Always pair it with its currency.

| Currency | Minor unit | Factor | Where it appears |
|---|---|---|---|
| `NGN` | kobo | 100 | Nigerian campuses, naira payments |
| `CAD` | cents | 100 | Canadian campuses |
| `XRP` | drops | 1,000,000 | XRP payments and XRP payouts |

```js
const FACTOR = { NGN: 100, CAD: 100, XRP: 1_000_000 };
const money = (amount, cur) =>
  `${(amount / FACTOR[cur]).toLocaleString(undefined, { maximumFractionDigits: cur === 'XRP' ? 6 : 2 })} ${cur}`;
money(250050, 'NGN'); // "2,500.5 NGN"
```
Requests that take a price (`POST /products`) accept **major units** (`2500.50`); responses always return minor units (`price_minor: 250050`).

A product's `currency` is its seller's campus currency. A buyer only sees products from their own campus, so they always see prices in their own currency.

### Pagination
List endpoints that paginate accept `page` (default 1) and `limit` (default 20, max 50) and return
`"page": { "page": 1, "limit": 20, "total": 57, "pages": 3 }` next to the list. Messages use cursor paging (`before`). Admin queues and notifications return plain lists.

### File uploads
`multipart/form-data`. Allowed types: jpg, png, webp (plus pdf for the KYC ID document). Max 5 MB per file. The server checks the file's real signature, so a renamed text file is rejected with `UNSUPPORTED_FILE`. Uploaded public images come back as absolute URLs.

### Rate limits
| Scope | Limit |
|---|---|
| Whole API | 300 requests / minute / IP |
| register, login, refresh, verify-email, resend-verification, forgot/reset-password, change-password | 30 / 15 minutes / IP |
| Sending messages | 30 / minute / IP |

Over the limit: `429` with `error.code = "RATE_LIMITED"`; standard `RateLimit-*` headers are sent.

---
## 3. Statuses and lifecycle

### Order (one checkout) `orders.status`
`pending_payment` -> `paid`, or `cancelled` (buyer cancelled / provider failed) or `expired` (not paid in time; stock released).

### Seller order (one seller's part) `seller_orders.status`
```
awaiting_payment -> paid -> shipped -> delivered -> completed
                      \________________/   |  ^
                         (shipping is       |  | refund rejected / cancelled
                          optional)         v  |
                                     refund_requested -> refunded
cancelled  (order cancelled or expired before payment)
```
- Sellers never see `awaiting_payment` or `cancelled` orders.
- `completed` means the money was released to the seller.

### The escrow timeline
| Step | What happens | Seller sees |
|---|---|---|
| Buyer pays | Order `paid`. The seller's share (sale price minus the 5% platform fee) is held in escrow. | `pendingPayout[currency]` |
| Seller marks delivered | `release_at = now + 7 days`. | still pending |
| Buyer confirms receipt | Refund window starts: `release_at` becomes `min(release_at, now + 3 days)`. | still pending |
| Buyer requests a refund (before `release_at`) | Status `refund_requested`. Payout frozen. | still pending |
| Admin approves refund | Status `refunded`. Seller money reversed, buyer refunded. | removed |
| Admin rejects / buyer withdraws request | Back to previous status. After a rejection the order is released on the next job run. | pending, then available |
| `release_at` passes, no open refund | Status `completed`. If the buyer never confirmed, `auto_completed = 1` and the buyer account is flagged. | `availableToWithdraw[currency]` |
| Seller requests a payout | Available money moves to a payout (`requested`). | `withdrawn` |
| Admin sends the money and marks it paid | Payout `paid`. (If marked `failed`, the money returns to available.) | |

The release job runs every minute.

### Payment `payment.status`
`initiated` -> `pending` -> `succeeded`, or `failed` / `expired`.

**Amounts must match.** An order is only marked paid when the provider confirms at least the order total, in the right currency. Paystack can charge the customer slightly more than the total when its fees are passed on to the customer; that is fine. Anything short of the total, or an XRP payment that is under the quote or goes to the wrong address or tag, is **not** accepted: the order stays unpaid, the polling response carries `issue: "payment_mismatch"`, and it is listed for admins in `GET /admin/payment-issues`.

### Product `status`
`draft` (not public) -> `active` -> `sold_out` (stock 0, automatic) -> back to `active` when restocked. `removed` is a soft delete.

### KYC `kyc_status`
`none` -> `pending` -> `approved`, or `rejected` (can resubmit).

### Payout `status`
`requested` -> `processing` -> `paid`, or `failed`.

### Currencies per payment method
| Method | Campus currency | Seller is paid in |
|---|---|---|
| `fiat` (Paystack) | NGN | NGN |
| `fiat` | CAD | *not available yet* |
| `xrp` (Xaman) | NGN or CAD | XRP |

---

## 4. Integration guide

### A. Sign up
1. `GET /universities` for the dropdown (each has `currency` and `country_code`).
2. `POST /auth/register` with `universityId`. The user is logged in straight away.
3. The email contains `CLIENT_URL/verify-email?token=...`. Your page calls `POST /auth/verify-email` with that token.
4. Password reset: emailed link `CLIENT_URL/reset-password?token=...` -> `POST /auth/reset-password`.

### B. Become a seller
1. `POST /kyc` (multipart). `GET /kyc/status` until `kycStatus` is `approved` (the user also gets a `kyc_approved` / `kyc_rejected` notification).
2. `POST /products` -> `POST /products/:id/images` -> `PATCH /products/:id` with `{ "status": "active" }`.
3. `POST /payouts/accounts` to be able to withdraw.

### C. Buy with naira (Paystack)
1. Browse `GET /products`, add with `POST /cart/items`, show `GET /cart` (stop the user if any item has an `issue`).
2. Optional: `GET /pickup-points`.
3. `POST /orders/checkout` with `{ "paymentMethod": "fiat" }`. Redirect the browser to `payment.authorizationUrl`.
4. Paystack sends the buyer back to `CLIENT_URL/orders/:id/payment-result`. There, poll `GET /orders/:id/payment` every 2-3 seconds until `status` is `paid` (or `cancelled` / `expired`). Paystack's webhook also confirms the payment server-side, so closing the tab does not lose the order.

### D. Buy with XRP (Xaman)
1. `POST /orders/checkout` with `{ "paymentMethod": "xrp" }`.
2. Show the amount (`payment.amountXrp`), a countdown to `payment.expiresAt` (5 minutes: the XRP price is locked until then), and the Xaman request: `payment.xaman.qrPng` on desktop, `payment.xaman.deeplink` on mobile.
3. Poll `GET /orders/:id/payment` every 2-3 seconds. It becomes `paid` once the payment is signed **and** confirmed on the XRP Ledger. If it turns `cancelled` or `expired`, let the user start checkout again.

### E. Fulfilment, receipt, refunds
- Seller: `GET /seller/orders` -> `POST /seller/orders/:id/ship` (optional) -> `POST /seller/orders/:id/deliver`.
- Buyer: `POST /orders/seller-orders/:id/confirm`, or `POST /orders/seller-orders/:id/refund` within the window. Show the deadline from `release_at`.
- Reviews unlock after delivery: `POST /products/:id/reviews`.

### F. Seller money screen
`GET /seller/summary` gives everything per currency: `pendingPayout`, `availableToWithdraw`, `balances.<currency>.withdrawn` and the list of pending sales. Withdraw with `POST /payouts`, track with `GET /payouts`.

### G. Callback URLs your frontend must provide
| URL | Used for |
|---|---|
| `/verify-email?token=` | email verification link |
| `/reset-password?token=` | password reset link |
| `/orders/:id/payment-result` | Paystack redirect after payment |
| `/orders/:id` | Xaman return link after signing |
| `/settings/wallet` | Xaman return link after connecting a wallet |

---

## 5. Endpoint reference


### Endpoint index

| Method | Path | Auth | Summary |
|---|---|---|---|
| POST | [`/auth/register`](#post-authregister) | Public | Create an account |
| POST | [`/auth/login`](#post-authlogin) | Public | Log in |
| POST | [`/auth/refresh`](#post-authrefresh) | Refresh cookie `ahia_rt` | Get a new access token |
| POST | [`/auth/logout`](#post-authlogout) | Refresh cookie (optional) | Log out this device |
| POST | [`/auth/logout-all`](#post-authlogout-all) | User (Bearer token) | Log out everywhere |
| GET | [`/auth/me`](#get-authme) | User (Bearer token) | Current user |
| POST | [`/auth/verify-email`](#post-authverify-email) | Public | Confirm email address |
| POST | [`/auth/resend-verification`](#post-authresend-verification) | User (Bearer token) | Send a new verification email |
| POST | [`/auth/forgot-password`](#post-authforgot-password) | Public | Request a password reset email |
| POST | [`/auth/reset-password`](#post-authreset-password) | Public | Set a new password |
| GET | [`/users/me`](#get-usersme) | User (Bearer token) | Get my profile |
| PATCH | [`/users/me`](#patch-usersme) | User (Bearer token) | Update my profile |
| POST | [`/users/me/avatar`](#post-usersmeavatar) | User (Bearer token) | Upload profile picture |
| POST | [`/users/me/change-password`](#post-usersmechange-password) | User (Bearer token) | Change password |
| GET | [`/universities`](#get-universities) | Public | University list for the registration form |
| GET | [`/pickup-points`](#get-pickup-points) | User (Bearer token) | Campus meetup spots |
| GET | [`/categories`](#get-categories) | Public | Category tree |
| POST | [`/kyc`](#post-kyc) | User with verified email | Submit ID for verification |
| GET | [`/kyc/status`](#get-kycstatus) | User (Bearer token) | My verification status |
| GET | [`/products`](#get-products) | Optional token (guests allowed) | Browse / search products |
| GET | [`/products/mine`](#get-productsmine) | User (Bearer token) | My listings |
| GET | [`/products/:id`](#get-productsid) | Optional token (guests allowed) | Product detail |
| POST | [`/products`](#post-products) | Seller (verified email + approved KYC) | Create a listing (as draft) |
| PATCH | [`/products/:id`](#patch-productsid) | User (Bearer token) (owner) | Edit a listing / publish / unpublish |
| DELETE | [`/products/:id`](#delete-productsid) | User (Bearer token) (owner) | Remove a listing |
| POST | [`/products/:id/images`](#post-productsidimages) | User (Bearer token) (owner) | Upload product images |
| DELETE | [`/products/:id/images/:imageId`](#delete-productsidimagesimageid) | User (Bearer token) (owner) | Delete a product image |
| GET | [`/products/:id/reviews`](#get-productsidreviews) | Public | Reviews for a product |
| POST | [`/products/:id/reviews`](#post-productsidreviews) | User (Bearer token) | Review a purchased product |
| GET | [`/cart`](#get-cart) | User (Bearer token) | Get my cart |
| POST | [`/cart/items`](#post-cartitems) | User (Bearer token) | Add to cart |
| PATCH | [`/cart/items/:productId`](#patch-cartitemsproductid) | User (Bearer token) | Set quantity |
| DELETE | [`/cart/items/:productId`](#delete-cartitemsproductid) | User (Bearer token) | Remove an item |
| DELETE | [`/cart`](#delete-cart) | User (Bearer token) | Empty the cart |
| GET | [`/wishlist`](#get-wishlist) | User (Bearer token) | My wishlist |
| POST | [`/wishlist/:productId`](#post-wishlistproductid) | User (Bearer token) | Add to wishlist |
| DELETE | [`/wishlist/:productId`](#delete-wishlistproductid) | User (Bearer token) | Remove from wishlist |
| POST | [`/orders/checkout`](#post-orderscheckout) | User with verified email | Check out the cart |
| GET | [`/orders/:id/payment`](#get-ordersidpayment) | User (Bearer token) (buyer) | Check / confirm payment |
| GET | [`/orders`](#get-orders) | User (Bearer token) | My orders |
| GET | [`/orders/:id`](#get-ordersid) | User (Bearer token) (buyer) | Order detail |
| POST | [`/orders/:id/cancel`](#post-ordersidcancel) | User (Bearer token) (buyer) | Cancel an unpaid order |
| GET | [`/orders/seller-orders/:id`](#get-ordersseller-ordersid) | User (Bearer token) (buyer) | One seller's part of my order |
| POST | [`/orders/seller-orders/:id/confirm`](#post-ordersseller-ordersidconfirm) | User (Bearer token) (buyer) | Confirm receipt |
| POST | [`/orders/seller-orders/:id/refund`](#post-ordersseller-ordersidrefund) | User (Bearer token) (buyer) | Request a refund |
| POST | [`/orders/refunds/:id/cancel`](#post-ordersrefundsidcancel) | User (Bearer token) (buyer) | Withdraw my refund request |
| GET | [`/seller/summary`](#get-sellersummary) | User (Bearer token) | Balances and pending sales |
| GET | [`/seller/orders`](#get-sellerorders) | User (Bearer token) | Orders I need to fulfil |
| GET | [`/seller/orders/:id`](#get-sellerordersid) | User (Bearer token) (seller) | Seller order detail |
| POST | [`/seller/orders/:id/ship`](#post-sellerordersidship) | User (Bearer token) (seller) | Mark as shipped |
| POST | [`/seller/orders/:id/deliver`](#post-sellerordersiddeliver) | User (Bearer token) (seller) | Mark as delivered |
| GET | [`/wallets`](#get-wallets) | User (Bearer token) | My connected wallets |
| POST | [`/wallets/xaman/connect`](#post-walletsxamanconnect) | User (Bearer token) | Start "connect wallet" |
| GET | [`/wallets/xaman/connect/:uuid`](#get-walletsxamanconnectuuid) | User (Bearer token) | Finish "connect wallet" |
| DELETE | [`/wallets/:id`](#delete-walletsid) | User (Bearer token) | Remove a wallet |
| GET | [`/payouts/accounts`](#get-payoutsaccounts) | User (Bearer token) | My payout accounts |
| POST | [`/payouts/accounts`](#post-payoutsaccounts) | User (Bearer token) with approved KYC | Add a payout account |
| POST | [`/payouts/accounts/:id/default`](#post-payoutsaccountsiddefault) | User (Bearer token) | Make default |
| DELETE | [`/payouts/accounts/:id`](#delete-payoutsaccountsid) | User (Bearer token) | Delete an account |
| POST | [`/payouts`](#post-payouts) | User (Bearer token) with approved KYC | Withdraw available balance |
| GET | [`/payouts`](#get-payouts) | User (Bearer token) | My payout history |
| POST | [`/conversations`](#post-conversations) | User (Bearer token) | Start (or reopen) a conversation |
| GET | [`/conversations`](#get-conversations) | User (Bearer token) | My conversations |
| GET | [`/conversations/unread-count`](#get-conversationsunread-count) | User (Bearer token) | Total unread messages |
| GET | [`/conversations/:id/messages`](#get-conversationsidmessages) | User (Bearer token) (participant) | Messages in a thread |
| POST | [`/conversations/:id/messages`](#post-conversationsidmessages) | User (Bearer token) (participant) | Send a message |
| GET | [`/notifications`](#get-notifications) | User (Bearer token) | My notifications |
| POST | [`/notifications/read`](#post-notificationsread) | User (Bearer token) | Mark as read |
| POST | [`/reports`](#post-reports) | User (Bearer token) | Report a product, user or message |
| POST | [`/webhooks/paystack`](#post-webhookspaystack) | Paystack signature (`x-paystack-signature`, HMAC SHA-512 of the raw body) | Paystack event receiver |
| GET | [`/admin/kyc`](#get-adminkyc) | Admin | KYC review queue |
| GET | [`/admin/kyc/:id`](#get-adminkycid) | Admin | KYC submission detail |
| GET | [`/admin/kyc/:id/file/:which`](#get-adminkycidfilewhich) | Admin | View the uploaded ID image |
| POST | [`/admin/kyc/:id/approve`](#post-adminkycidapprove) | Admin | Approve KYC |
| POST | [`/admin/kyc/:id/reject`](#post-adminkycidreject) | Admin | Reject KYC |
| POST | [`/admin/categories`](#post-admincategories) | Admin | Create a category |
| PATCH | [`/admin/categories/:id`](#patch-admincategoriesid) | Admin | Edit a category |
| POST | [`/admin/universities`](#post-adminuniversities) | Admin | Add a university to the bank |
| PATCH | [`/admin/universities/:id`](#patch-adminuniversitiesid) | Admin | Activate / deactivate a university |
| POST | [`/admin/pickup-points`](#post-adminpickup-points) | Admin | Add a campus pickup point |
| PATCH | [`/admin/products/:id`](#patch-adminproductsid) | Admin | Moderate a product |
| GET | [`/admin/payment-issues`](#get-adminpayment-issues) | Admin | Payments that need manual attention |
| GET | [`/admin/refunds`](#get-adminrefunds) | Admin | Refund requests |
| POST | [`/admin/refunds/:id/approve`](#post-adminrefundsidapprove) | Admin | Approve a refund |
| POST | [`/admin/refunds/:id/reject`](#post-adminrefundsidreject) | Admin | Reject a refund |
| POST | [`/admin/refunds/:id/mark-paid`](#post-adminrefundsidmark-paid) | Admin | Record a manual refund as sent |
| GET | [`/admin/payouts`](#get-adminpayouts) | Admin | Payout queue |
| POST | [`/admin/payouts/:id/processing`](#post-adminpayoutsidprocessing) | Admin | Mark payout as processing |
| POST | [`/admin/payouts/:id/paid`](#post-adminpayoutsidpaid) | Admin | Mark payout as paid |
| POST | [`/admin/payouts/:id/fail`](#post-adminpayoutsidfail) | Admin | Mark payout as failed |
| GET | [`/admin/reports`](#get-adminreports) | Admin | User reports |
| PATCH | [`/admin/reports/:id`](#patch-adminreportsid) | Admin | Update a report |
| GET | [`/admin/flags`](#get-adminflags) | Admin | Flagged users |
| POST | [`/admin/flags/:id/resolve`](#post-adminflagsidresolve) | Admin | Resolve a flag |
| GET | [`/admin/users`](#get-adminusers) | Admin | Search users |
| PATCH | [`/admin/users/:id/status`](#patch-adminusersidstatus) | Admin | Suspend / reactivate a user |
| POST | [`/dev/mock-pay/:reference`](#post-devmock-payreference) | Public | Pretend the buyer paid on Paystack |
| POST | [`/dev/mock-sign/:uuid`](#post-devmock-signuuid) | Public | Pretend the buyer signed in Xaman |


### Auth

Register, log in, keep the session alive, verify email, reset password. Access tokens last 15 minutes; the refresh token lives in an httpOnly cookie named `ahia_rt` (path `/api/v1/auth`), so browser calls to `/auth/refresh` and `/auth/logout` need `credentials: 'include'`.

#### POST /auth/register

**Create an account**

**Auth:** Public

The user picks a university from `GET /universities`. Country and base currency are attached from that university on the server; the client cannot choose them. Logs the user in immediately (sets the refresh cookie) and sends a verification email.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| email | string | yes | Valid email, max 255. Trimmed and lowercased. |
| password | string | yes | 8 to 72 characters, at least one letter and one number. |
| firstName | string | yes | 1 to 80 characters. |
| lastName | string | yes | 1 to 80 characters. |
| phone | string | no | 7 to 15 digits, optional leading `+`. Spaces, dashes and brackets are stripped. Empty string is treated as omitted. |
| universityId | integer | yes | Must be an active university. |

**Example request**

```json
{
  "email": "seller@t.com",
  "password": "Passw0rdX",
  "firstName": "Seller",
  "lastName": "Test",
  "universityId": 1
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 2,
      "email": "seller@t.com",
      "phone": null,
      "role": "user",
      "kyc_status": "none",
      "email_verified_at": null,
      "created_at": "2026-10-23T01:35:17.000Z",
      "first_name": "Seller",
      "last_name": "Test",
      "display_name": "Seller Test",
      "avatar_url": null,
      "bio": null,
      "campus_location": null,
      "university_id": 1,
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "currency": "NGN",
      "country_code": "NG",
      "country_name": "Nigeria"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Validation failed |
| 400 | `INVALID_UNIVERSITY` | Selected university is not available |
| 409 | `EMAIL_TAKEN` | An account with this email already exists |
| 409 | `PHONE_TAKEN` | An account with this phone number already exists |
| 429 | `RATE_LIMITED` | Too many requests, slow down |

---

#### POST /auth/login

**Log in**

**Auth:** Public

Returns the user and an access token, and sets the refresh cookie.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| email | string | yes | Case-insensitive. |
| password | string | yes |  |

**Example request**

```json
{
  "email": "admin@t.com",
  "password": "Passw0rdX"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 1,
      "email": "admin@t.com",
      "phone": null,
      "role": "admin",
      "kyc_status": "approved",
      "email_verified_at": "2026-10-23T01:35:13.000Z",
      "created_at": "2026-10-23T01:35:13.000Z",
      "first_name": "Ahia",
      "last_name": "Admin",
      "display_name": "Ahia Admin",
      "avatar_url": null,
      "bio": null,
      "campus_location": null,
      "university_id": 1,
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "currency": "NGN",
      "country_code": "NG",
      "country_name": "Nigeria"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 401 | `INVALID_CREDENTIALS` | same message for unknown email and wrong password |
| 403 | `ACCOUNT_SUSPENDED` | This account is suspended |

---

#### POST /auth/refresh

**Get a new access token**

**Auth:** Refresh cookie `ahia_rt`

No body. Rotates the refresh token: the response sets a new cookie and the old one stops working. Replaying an old refresh token revokes every session of that user (`REFRESH_REUSED`). Call this when you get `401 TOKEN_EXPIRED`.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 401 | `REFRESH_MISSING` | Refresh token missing |
| 401 | `REFRESH_INVALID` | Invalid refresh token |
| 401 | `REFRESH_EXPIRED` | Session expired, please log in again |
| 401 | `REFRESH_REUSED` | Session expired, please log in again |
| 401 | `ACCOUNT_UNAVAILABLE` | Account unavailable |

---

#### POST /auth/logout

**Log out this device**

**Auth:** Refresh cookie (optional)

Revokes the refresh token in the cookie and clears it. Always succeeds.

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---

#### POST /auth/logout-all

**Log out everywhere**

**Auth:** User (Bearer token)

Revokes every refresh token for the user.

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---

#### GET /auth/me

**Current user**

**Auth:** User (Bearer token)

Same shape as `GET /users/me`.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 2,
      "email": "seller@t.com",
      "phone": "+2348011112222",
      "role": "user",
      "kyc_status": "approved",
      "email_verified_at": "2026-10-23T01:35:17.000Z",
      "created_at": "2026-10-23T01:35:17.000Z",
      "first_name": "Seller",
      "last_name": "Test",
      "display_name": "Seller Test",
      "avatar_url": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "bio": "I sell things",
      "campus_location": "Hostel B",
      "university_id": 1,
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "currency": "NGN",
      "country_code": "NG",
      "country_name": "Nigeria"
    }
  }
}
```

---

#### POST /auth/verify-email

**Confirm email address**

**Auth:** Public

The `token` comes from the link emailed at registration: `CLIENT_URL/verify-email?token=...`. Links last 24 hours and work once.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| token | string | yes | 10 to 200 characters. |

**Example request**

```json
{
  "token": "A2BnIgH4OBMu--E8M3uu_l7-fWLBxAtAcfqiEdaqTNg"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `LINK_INVALID` | This verification link is invalid or has expired |

---

#### POST /auth/resend-verification

**Send a new verification email**

**Auth:** User (Bearer token)

Invalidates older links.

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `ALREADY_VERIFIED` | Email is already verified |

---

#### POST /auth/forgot-password

**Request a password reset email**

**Auth:** Public

Always returns 200 with the same message, whether or not the email is registered. The link lasts 1 hour.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| email | string | yes |  |

**Example request**

```json
{
  "email": "nobody@t.com"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "message": "If that email is registered, a reset link has been sent."
  }
}
```

---

#### POST /auth/reset-password

**Set a new password**

**Auth:** Public

Works once. All sessions are revoked, so the user must log in again.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| token | string | yes | From the reset email link. |
| password | string | yes | Same rules as registration. |

**Example request**

```json
{
  "token": "qX7jihjVL3dZ6ln6G9GoMzgSk80BrxOkbXl-aBk1lDw",
  "password": "Reset12345"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `LINK_INVALID` | This verification link is invalid or has expired |

---


### Profile

#### GET /users/me

**Get my profile**

**Auth:** User (Bearer token)

Includes university, country and base `currency` (NGN or CAD), `kyc_status` and `email_verified_at`.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 6,
      "email": "outsider@t.com",
      "phone": null,
      "role": "user",
      "kyc_status": "none",
      "email_verified_at": "2026-10-23T01:35:18.000Z",
      "created_at": "2026-10-23T01:35:18.000Z",
      "first_name": "Outsider",
      "last_name": "Test",
      "display_name": "Outsider Test",
      "avatar_url": null,
      "bio": null,
      "campus_location": null,
      "university_id": 4,
      "university_name": "University of Toronto",
      "university_short_name": "UofT",
      "currency": "CAD",
      "country_code": "CA",
      "country_name": "Canada"
    }
  }
}
```

---

#### PATCH /users/me

**Update my profile**

**Auth:** User (Bearer token)

Send only the fields you want to change (at least one). Email cannot be changed here.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| firstName | string | no | 1 to 80. |
| lastName | string | no | 1 to 80. |
| displayName | string | no | 1 to 100. Shown to other users. |
| bio | string \| null | no | Max 500. |
| campusLocation | string \| null | no | Max 150, e.g. a hostel name. |
| phone | string \| null | no | Same format as registration. Must be unique. |

**Example request**

```json
{
  "bio": "I sell things",
  "campusLocation": "Hostel B",
  "phone": "+234 801 111 2222"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 2,
      "email": "seller@t.com",
      "phone": "+2348011112222",
      "role": "user",
      "kyc_status": "none",
      "email_verified_at": "2026-10-23T01:35:17.000Z",
      "created_at": "2026-10-23T01:35:17.000Z",
      "first_name": "Seller",
      "last_name": "Test",
      "display_name": "Seller Test",
      "avatar_url": null,
      "bio": "I sell things",
      "campus_location": "Hostel B",
      "university_id": 1,
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "currency": "NGN",
      "country_code": "NG",
      "country_name": "Nigeria"
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `PHONE_TAKEN` | An account with this phone number already exists |

---

#### POST /users/me/avatar

**Upload profile picture**

**Auth:** User (Bearer token)

`multipart/form-data`.

**Request body** (`multipart/form-data`)

| Field | Type | Required | Notes |
|---|---|---|---|
| avatar | file | yes | jpg, png or webp, max 5 MB. Content is checked by file signature, not by the name or mime type the client sends. |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 2,
      "email": "seller@t.com",
      "phone": "+2348011112222",
      "role": "user",
      "kyc_status": "none",
      "email_verified_at": "2026-10-23T01:35:17.000Z",
      "created_at": "2026-10-23T01:35:17.000Z",
      "first_name": "Seller",
      "last_name": "Test",
      "display_name": "Seller Test",
      "avatar_url": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "bio": "I sell things",
      "campus_location": "Hostel B",
      "university_id": 1,
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "currency": "NGN",
      "country_code": "NG",
      "country_name": "Nigeria"
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `FILE_REQUIRED` | Upload a photo or scan of your ID in the "idFile" field |
| 400 | `UNSUPPORTED_FILE` | Unsupported file type. Allowed: ... |
| 413 | `FILE_TOO_LARGE` | File too large (max 5MB) |

---

#### POST /users/me/change-password

**Change password**

**Auth:** User (Bearer token)

Revokes all sessions, so log the user in again afterwards.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| currentPassword | string | yes |  |
| newPassword | string | yes | Same rules as registration. |

**Example request**

```json
{
  "currentPassword": "Passw0rdX",
  "newPassword": "Another1234"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "message": "Password changed. Please log in again."
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 401 | `INVALID_CREDENTIALS` | Invalid email or password |

---


### Campus data

#### GET /universities

**University list for the registration form**

**Auth:** Public

Active universities only, each with its country and base currency.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "universities": [
      {
        "id": 5,
        "name": "University of British Columbia",
        "short_name": "UBC",
        "city": "Vancouver",
        "currency": "CAD",
        "country_code": "CA",
        "country_name": "Canada"
      }
    ]
  }
}
```

---

#### GET /pickup-points

**Campus meetup spots**

**Auth:** User (Bearer token)

Pickup points for the logged-in user's university. Pass an `id` as `pickupPointId` at checkout.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "pickupPoints": [
      {
        "id": 6,
        "name": "Library Steps",
        "description": "Behind the main library"
      }
    ]
  }
}
```

---

#### GET /categories

**Category tree**

**Auth:** Public

Top-level categories with nested `children`.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "categories": [
      {
        "id": 1,
        "parent_id": null,
        "name": "Electronics",
        "slug": "electronics",
        "icon": null,
        "position": 0,
        "children": [
          {
            "id": 2,
            "parent_id": 1,
            "name": "Phones & Tablets",
            "slug": "phones-and-tablets",
            "icon": null,
            "position": 1,
            "children": []
          }
        ]
      }
    ]
  }
}
```

---


### KYC (ID verification)

A user must have an **approved** KYC before they can create listings or add payout accounts. ID files are stored privately and never served publicly; only admins can view them.

#### POST /kyc

**Submit ID for verification**

**Auth:** User with verified email

`multipart/form-data`. Moves `kyc_status` to `pending`. Cannot be submitted again while pending or after approval; after a rejection the user can resubmit.

**Request body** (`multipart/form-data`)

| Field | Type | Required | Notes |
|---|---|---|---|
| idType | string | yes | `national_id` \| `passport` \| `drivers_license` \| `student_id` \| `voters_card` |
| idNumber | string | yes | 4 to 40 characters. Encrypted at rest. |
| idFile | file | yes | jpg, png, webp or pdf, max 5 MB. |
| selfie | file | no | jpg, png or webp, max 5 MB. |

**Response `201`**

```json
{
  "success": true,
  "data": {
    "status": "pending"
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 403 | `EMAIL_NOT_VERIFIED` | Verify your email first |
| 409 | `KYC_PENDING` | Your verification is already under review |
| 409 | `KYC_ALREADY_APPROVED` | You are already verified |
| 400 | `FILE_REQUIRED` | Upload a photo or scan of your ID in the "idFile" field |
| 400 | `UNSUPPORTED_FILE` | Unsupported file type. Allowed: ... |

---

#### GET /kyc/status

**My verification status**

**Auth:** User (Bearer token)

`kycStatus` is `none | pending | approved | rejected`. `latestSubmission.rejection_reason` explains a rejection.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "kycStatus": "rejected",
    "latestSubmission": {
      "id": 2,
      "id_type": "national_id",
      "status": "rejected",
      "rejection_reason": "Blurry photo",
      "submitted_at": "2026-10-23T01:35:18.000Z",
      "reviewed_at": "2026-10-23T01:35:19.000Z"
    }
  }
}
```

---


### Products

**Visibility rule:** guests browse products from every university. A logged-in user only ever sees products from their own university (another university's product returns `404`). Prices are integers in minor units (kobo / cents) in the seller's campus currency.

#### GET /products

**Browse / search products**

**Auth:** Optional token (guests allowed)

Only `active` products. The response `scope` is `all_universities` for guests and `my_university` for logged-in users.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no | Default 1. |
| limit | integer | no | Default 20, max 50. |
| q | string | no | Matches title and description. |
| category | integer | no | Category id; includes its sub-categories. |
| minPrice | number | no | In major units (e.g. 2500.50). |
| maxPrice | number | no | In major units. |
| condition | string | no | `new` \| `like_new` \| `used` \| `refurbished` |
| sort | string | no | `newest` (default) \| `price_asc` \| `price_desc` |
| university | integer | no | Guests only: filter to one university. Ignored when logged in. |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "products": [
      {
        "id": 3,
        "title": "Last Unit Lamp",
        "price_minor": 50000,
        "currency": "NGN",
        "condition_type": "used",
        "stock": 1,
        "status": "active",
        "created_at": "2026-10-23T01:35:19.000Z",
        "university_id": 1,
        "university_short_name": "UNIBEN",
        "university_name": "University of Benin",
        "seller_id": 2,
        "seller_name": "Seller Test",
        "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
        "category_id": 10,
        "category_name": "Home & Hostel",
        "image_url": "http://localhost:4000/uploads/products/79b1d9c4-cdf9-4d0d-9b03-21cd89869483.png"
      }
    ],
    "page": {
      "page": 1,
      "limit": 50,
      "total": 3,
      "pages": 1
    },
    "scope": "all_universities"
  }
}
```

---

#### GET /products/mine

**My listings**

**Auth:** User (Bearer token)

Includes drafts. Defaults to draft, active and sold_out.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no |  |
| limit | integer | no |  |
| status | string | no | `draft` \| `active` \| `sold_out` \| `removed` |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "products": [
      {
        "id": 4,
        "title": "iPhone 12 128GB",
        "price_minor": 250050,
        "currency": "NGN",
        "condition_type": "used",
        "stock": 5,
        "status": "draft",
        "created_at": "2026-10-23T01:35:19.000Z",
        "university_id": 1,
        "university_short_name": "UNIBEN",
        "university_name": "University of Benin",
        "seller_id": 2,
        "seller_name": "Seller Test",
        "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
        "category_id": 2,
        "category_name": "Phones & Tablets",
        "image_url": null
      }
    ],
    "page": {
      "page": 1,
      "limit": 20,
      "total": 3,
      "pages": 1
    }
  }
}
```

---

#### GET /products/:id

**Product detail**

**Auth:** Optional token (guests allowed)

Includes images, seller name, seller rating and review count. Draft and removed products are visible only to their seller and admins. Counts a view.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "product": {
      "id": 1,
      "seller_id": 2,
      "university_id": 1,
      "category_id": 2,
      "title": "iPhone 12 128GB",
      "description": "Clean",
      "price_minor": 250050,
      "currency": "NGN",
      "condition_type": "used",
      "stock": 5,
      "status": "active",
      "view_count": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "updated_at": "2026-10-23T01:35:19.000Z",
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "seller_kyc_status": "approved",
      "category_name": "Phones & Tablets",
      "seller_rating": null,
      "seller_review_count": 0,
      "images": [
        {
          "id": 1,
          "url": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
          "position": 0
        }
      ]
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 404 | `NOT_FOUND` | Product not found |

---

#### POST /products

**Create a listing (as draft)**

**Auth:** Seller (verified email + approved KYC)

The product is stored with the seller's `university_id` and `currency`. Add images, then publish with `PATCH` `status: "active"`.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| title | string | yes | 3 to 200. |
| description | string | no | Max 5000. |
| price | number | yes | Major units, greater than 0, max 2 decimal places (2500.50 is stored as 250050). |
| categoryId | integer | yes | Existing category. |
| condition | string | no | `new` \| `like_new` \| `used` (default) \| `refurbished` |
| stock | integer | no | 1 to 10000. Default 1. |

**Example request**

```json
{
  "title": "iPhone 12 128GB",
  "description": "Clean",
  "price": 2500.5,
  "categoryId": 2,
  "condition": "used",
  "stock": 5
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "product": {
      "id": 1,
      "seller_id": 2,
      "university_id": 1,
      "category_id": 2,
      "title": "iPhone 12 128GB",
      "description": "Clean",
      "price_minor": 250050,
      "currency": "NGN",
      "condition_type": "used",
      "stock": 5,
      "status": "draft",
      "view_count": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "updated_at": "2026-10-23T01:35:19.000Z",
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "seller_kyc_status": "approved",
      "category_name": "Phones & Tablets",
      "seller_rating": null,
      "seller_review_count": 0,
      "images": []
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 403 | `KYC_REQUIRED` | Complete ID verification (KYC) before selling |
| 403 | `EMAIL_NOT_VERIFIED` | Verify your email first |
| 400 | `INVALID_CATEGORY` | Category not found |
| 400 | `VALIDATION_ERROR` | Validation failed |

---

#### PATCH /products/:id

**Edit a listing / publish / unpublish**

**Auth:** User (Bearer token) (owner)

Send only changed fields. Publishing (`status: "active"`) needs at least one image. Setting `stock: 0` on an active product makes it `sold_out`; raising stock on a sold_out product makes it `active` again.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| title | string | no |  |
| description | string | no |  |
| price | number | no |  |
| categoryId | integer | no |  |
| condition | string | no |  |
| stock | integer | no | 0 to 10000. |
| status | string | no | `draft` \| `active` \| `removed` |

**Example request**

```json
{
  "status": "active"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "product": {
      "id": 1,
      "seller_id": 2,
      "university_id": 1,
      "category_id": 2,
      "title": "iPhone 12 128GB",
      "description": "Clean",
      "price_minor": 250050,
      "currency": "NGN",
      "condition_type": "used",
      "stock": 5,
      "status": "active",
      "view_count": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "updated_at": "2026-10-23T01:35:19.000Z",
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "seller_kyc_status": "approved",
      "category_name": "Phones & Tablets",
      "seller_rating": null,
      "seller_review_count": 0,
      "images": [
        {
          "id": 1,
          "url": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
          "position": 0
        }
      ]
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `IMAGE_REQUIRED` | Add at least one image before publishing |
| 400 | `PRODUCT_REMOVED` | This listing was removed |
| 404 | `NOT_FOUND` | Product not found |

---

#### DELETE /products/:id

**Remove a listing**

**Auth:** User (Bearer token) (owner)

Soft delete (`status: removed`). Existing orders keep their snapshot of the item.

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---

#### POST /products/:id/images

**Upload product images**

**Auth:** User (Bearer token) (owner)

`multipart/form-data`. A listing can have at most 6 images in total; the first one is the cover.

**Request body** (`multipart/form-data`)

| Field | Type | Required | Notes |
|---|---|---|---|
| images | file[] | yes | One or more files, jpg/png/webp, max 5 MB each. |

**Response `201`**

```json
{
  "success": true,
  "data": {
    "product": {
      "id": 1,
      "seller_id": 2,
      "university_id": 1,
      "category_id": 2,
      "title": "iPhone 12 128GB",
      "description": "Clean",
      "price_minor": 250050,
      "currency": "NGN",
      "condition_type": "used",
      "stock": 5,
      "status": "draft",
      "view_count": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "updated_at": "2026-10-23T01:35:19.000Z",
      "university_name": "University of Benin",
      "university_short_name": "UNIBEN",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "seller_kyc_status": "approved",
      "category_name": "Phones & Tablets",
      "seller_rating": null,
      "seller_review_count": 0,
      "images": [
        {
          "id": 1,
          "url": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
          "position": 0
        }
      ]
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `TOO_MANY_IMAGES` | A listing can have at most ... images |
| 400 | `UNSUPPORTED_FILE` | Unsupported file type. Allowed: ... |
| 400 | `FILE_REQUIRED` | Upload a photo or scan of your ID in the "idFile" field |

---

#### DELETE /products/:id/images/:imageId

**Delete a product image**

**Auth:** User (Bearer token) (owner)

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---


### Reviews

Only a buyer whose order containing the product is `delivered` or `completed` can review it, once per order item.

#### GET /products/:id/reviews

**Reviews for a product**

**Auth:** Public

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "reviews": [
      {
        "id": 1,
        "rating": 5,
        "body": "Great phone",
        "created_at": "2026-10-23T01:35:20.000Z",
        "reviewer_name": "Buyer Test",
        "reviewer_avatar": null
      }
    ],
    "summary": {
      "count": 1,
      "average": 5
    },
    "page": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "pages": 1
    }
  }
}
```

---

#### POST /products/:id/reviews

**Review a purchased product**

**Auth:** User (Bearer token)

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| sellerOrderId | integer | yes | The seller order that contained this product (from your order). |
| rating | integer | yes | 1 to 5. |
| body | string | no | Max 1000. |

**Example request**

```json
{
  "sellerOrderId": 5,
  "rating": 5,
  "body": "Great phone"
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "id": 1
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 403 | `NOT_REVIEWABLE` | You can only review products from your own delivered orders |
| 409 | `ALREADY_REVIEWED` | You already reviewed this product for this order |

---


### Cart and wishlist

The cart only accepts products from the user's own university and never your own products. Each cart item reports an `issue` (`null`, `unavailable` or `insufficient_stock`); items with an issue are excluded from totals and block checkout until removed.

#### GET /cart

**Get my cart**

**Auth:** User (Bearer token)

Grouped by seller, because delivery, escrow and refunds are per seller.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "cart": {
      "currency": "NGN",
      "sellers": [],
      "itemCount": 0,
      "subtotalMinor": 0,
      "hasIssues": false
    }
  }
}
```

---

#### POST /cart/items

**Add to cart**

**Auth:** User (Bearer token)

Adds to the existing quantity. Returns the whole cart.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| productId | integer | yes |  |
| quantity | integer | no | 1 to 100. Default 1. |

**Example request**

```json
{
  "productId": 1,
  "quantity": 2
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "cart": {
      "currency": "NGN",
      "sellers": [
        {
          "sellerId": 2,
          "sellerName": "Seller Test",
          "items": [
            {
              "productId": 1,
              "title": "iPhone 12 128GB",
              "imageUrl": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
              "unitPriceMinor": 250050,
              "quantity": 2,
              "lineTotalMinor": 500100,
              "availableStock": 5,
              "issue": null
            }
          ],
          "subtotalMinor": 500100
        }
      ],
      "itemCount": 2,
      "subtotalMinor": 500100,
      "hasIssues": false
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `OWN_PRODUCT` | You cannot buy your own product |
| 400 | `INSUFFICIENT_STOCK` | Only ... in stock |
| 404 | `NOT_FOUND` | Product not found |

---

#### PATCH /cart/items/:productId

**Set quantity**

**Auth:** User (Bearer token)

Replaces the quantity.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| quantity | integer | yes | 1 to 100. |

**Example request**

```json
{
  "quantity": 2
}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "cart": {
      "currency": "NGN",
      "sellers": [
        {
          "sellerId": 2,
          "sellerName": "Seller Test",
          "items": [
            {
              "productId": 1,
              "title": "iPhone 12 128GB",
              "imageUrl": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
              "unitPriceMinor": 250050,
              "quantity": 2,
              "lineTotalMinor": 500100,
              "availableStock": 5,
              "issue": null
            }
          ],
          "subtotalMinor": 500100
        }
      ],
      "itemCount": 3,
      "subtotalMinor": 600100,
      "hasIssues": false
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `INSUFFICIENT_STOCK` | Only ... in stock |
| 404 | `NOT_FOUND` | Product not found |

---

#### DELETE /cart/items/:productId

**Remove an item**

**Auth:** User (Bearer token)

**Response `200`**

```json
{
  "success": true,
  "data": {
    "cart": {
      "currency": "NGN",
      "sellers": [
        {
          "sellerId": 2,
          "sellerName": "Seller Test",
          "items": [
            {
              "productId": 1,
              "title": "iPhone 12 128GB",
              "imageUrl": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
              "unitPriceMinor": 250050,
              "quantity": 2,
              "lineTotalMinor": 500100,
              "availableStock": 5,
              "issue": null
            }
          ],
          "subtotalMinor": 500100
        }
      ],
      "itemCount": 3,
      "subtotalMinor": 600100,
      "hasIssues": false
    }
  }
}
```

---

#### DELETE /cart

**Empty the cart**

**Auth:** User (Bearer token)

**Response `200`**

```json
{
  "success": true,
  "data": {
    "cart": {
      "currency": "NGN",
      "sellers": [],
      "itemCount": 0,
      "subtotalMinor": 0,
      "hasIssues": false
    }
  }
}
```

---

#### GET /wishlist

**My wishlist**

**Auth:** User (Bearer token)

**Response `200`**

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": 3,
        "title": "Last Unit Lamp",
        "price_minor": 50000,
        "currency": "NGN",
        "status": "active",
        "stock": 1,
        "added_at": "2026-10-23T01:35:19.000Z",
        "image_url": "http://localhost:4000/uploads/products/79b1d9c4-cdf9-4d0d-9b03-21cd89869483.png"
      }
    ]
  }
}
```

---

#### POST /wishlist/:productId

**Add to wishlist**

**Auth:** User (Bearer token)

Same visibility rules as browsing (404 for another university's product).

**Response `201`**

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": 3,
        "title": "Last Unit Lamp",
        "price_minor": 50000,
        "currency": "NGN",
        "status": "active",
        "stock": 1,
        "added_at": "2026-10-23T01:35:19.000Z",
        "image_url": "http://localhost:4000/uploads/products/79b1d9c4-cdf9-4d0d-9b03-21cd89869483.png"
      }
    ]
  }
}
```

---

#### DELETE /wishlist/:productId

**Remove from wishlist**

**Auth:** User (Bearer token)

**Response `200`**

```json
{
  "success": true,
  "data": {
    "items": []
  }
}
```

---


### Checkout and orders (buyer)

An **order** is one checkout. It is split into one **seller order** per seller; each seller order has its own status, delivery, refund window and payout. See *Statuses* for the lifecycle.

#### POST /orders/checkout

**Check out the cart**

**Auth:** User with verified email

Reserves stock (30 minutes for naira, 5 minutes for an XRP quote) and starts the payment. A buyer has one open checkout at a time: starting a new one cancels any earlier unpaid order.

- `paymentMethod: "fiat"` pays in the campus currency. Only **NGN (Paystack)** is available today; CAD campuses get `PAYMENT_METHOD_UNAVAILABLE`.
- `paymentMethod: "xrp"` pays with Xaman. The price is quoted in XRP at the current rate; `amountDrops` is exact (1 XRP = 1,000,000 drops) and `destinationTag` equals the order id.

After paying, poll `GET /orders/:id/payment`.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| paymentMethod | string | yes | `fiat` \| `xrp` |
| pickupPointId | integer | no | A pickup point at your university. |

**Example request: Naira via Paystack**

```json
{
  "paymentMethod": "fiat"
}
```

**Response `201`: Naira via Paystack**

```json
{
  "success": true,
  "data": {
    "order": {
      "id": 1,
      "order_number": "AH-MVKASO2B-CDC2FC",
      "buyer_id": 4,
      "university_id": 1,
      "price_currency": "NGN",
      "payment_currency": "NGN",
      "payment_method": "paystack",
      "subtotal_minor": 650100,
      "total_paid_minor": 650100,
      "fx_rate": null,
      "status": "pending_payment",
      "paid_at": null,
      "created_at": "2026-10-23T01:35:19.000Z",
      "sellerOrders": [
        {
          "id": 1,
          "order_id": 1,
          "seller_id": 2,
          "buyer_id": 4,
          "subtotal_minor": 550100,
          "settle_currency": "NGN",
          "settle_gross_minor": 550100,
          "status": "awaiting_payment",
          "pickup_point_id": null,
          "shipped_at": null,
          "delivered_at": null,
          "buyer_confirmed_at": null,
          "release_at": null,
          "completed_at": null,
          "auto_completed": 0,
          "created_at": "2026-10-23T01:35:19.000Z",
          "order_number": "AH-MVKASO2B-CDC2FC",
          "payment_method": "paystack",
          "payment_currency": "NGN",
          "order_status": "pending_payment",
          "seller_name": "Seller Test",
          "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
          "buyer_name": "Buyer Test",
          "buyer_avatar": null,
          "pickup_point": null,
          "items": [
            {
              "id": 1,
              "seller_order_id": 1,
              "product_id": 1,
              "title": "iPhone 12 128GB",
              "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
              "unit_price_minor": 250050,
              "quantity": 2
            }
          ]
        }
      ],
      "payment": {
        "provider": "paystack",
        "status": "pending",
        "reference": "ahia_AH-MVKASO2B-CDC2FC_d422c1",
        "expiresAt": "2026-10-23T02:05:19.000Z",
        "destinationTag": null,
        "txHash": null
      }
    },
    "payment": {
      "provider": "paystack",
      "reference": "ahia_AH-MVKASO2B-CDC2FC_d422c1",
      "amountMinor": 650100,
      "currency": "NGN",
      "authorizationUrl": "https://mock.paystack.local/pay/ahia_AH-MVKASO2B-CDC2FC_d422c1",
      "expiresAt": "2026-10-23T02:05:19.772Z"
    }
  }
}
```

**Example request: XRP via Xaman**

```json
{
  "paymentMethod": "xrp"
}
```

**Response `201`: XRP via Xaman**

```json
{
  "success": true,
  "data": {
    "order": {
      "id": 2,
      "order_number": "AH-MVKASO3F-3B95E1",
      "buyer_id": 4,
      "university_id": 1,
      "price_currency": "NGN",
      "payment_currency": "XRP",
      "payment_method": "xrp",
      "subtotal_minor": 600100,
      "total_paid_minor": 6001000,
      "fx_rate": "1000.00000000",
      "status": "pending_payment",
      "paid_at": null,
      "created_at": "2026-10-23T01:35:19.000Z",
      "sellerOrders": [
        {
          "id": 3,
          "order_id": 2,
          "seller_id": 2,
          "buyer_id": 4,
          "subtotal_minor": 500100,
          "settle_currency": "XRP",
          "settle_gross_minor": 5001000,
          "status": "awaiting_payment",
          "pickup_point_id": null,
          "shipped_at": null,
          "delivered_at": null,
          "buyer_confirmed_at": null,
          "release_at": null,
          "completed_at": null,
          "auto_completed": 0,
          "created_at": "2026-10-23T01:35:19.000Z",
          "order_number": "AH-MVKASO3F-3B95E1",
          "payment_method": "xrp",
          "payment_currency": "XRP",
          "order_status": "pending_payment",
          "seller_name": "Seller Test",
          "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
          "buyer_name": "Buyer Test",
          "buyer_avatar": null,
          "pickup_point": null,
          "items": [
            {
              "id": 4,
              "seller_order_id": 3,
              "product_id": 1,
              "title": "iPhone 12 128GB",
              "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
              "unit_price_minor": 250050,
              "quantity": 2
            }
          ]
        }
      ],
      "payment": {
        "provider": "xaman_xrpl",
        "status": "pending",
        "reference": "ahia_AH-MVKASO3F-3B95E1_326bd9",
        "expiresAt": "2026-10-23T01:40:19.000Z",
        "destinationTag": 2,
        "txHash": null
      }
    },
    "payment": {
      "provider": "xaman_xrpl",
      "reference": "ahia_AH-MVKASO3F-3B95E1_326bd9",
      "amountDrops": 6001000,
      "amountXrp": 6.001,
      "destination": "rMockPlatformAddress11111111111111",
      "destinationTag": 2,
      "expiresAt": "2026-10-23T01:40:19.804Z",
      "xaman": {
        "payloadUuid": "c26d9bba-c09e-44d5-867b-b207ce72f2b2",
        "deeplink": "https://xumm.app/sign/c26d9bba-c09e-44d5-867b-b207ce72f2b2",
        "qrPng": "https://xumm.app/sign/c26d9bba-c09e-44d5-867b-b207ce72f2b2_q.png"
      }
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `CART_EMPTY` | Your cart is empty |
| 400 | `PAYMENT_METHOD_UNAVAILABLE` | Card payments in CAD are not available yet. Pay with XRP instead. |
| 400 | `INVALID_PICKUP_POINT` | Pickup point not found at your university |
| 409 | `ITEM_UNAVAILABLE` | "..." is no longer available |
| 409 | `INSUFFICIENT_STOCK` | Only ... in stock |
| 403 | `EMAIL_NOT_VERIFIED` | Verify your email first |
| 503 | `PAYMENTS_UNAVAILABLE` | Naira payments are not configured |
| 503 | `RATE_UNAVAILABLE` | XRP price is temporarily unavailable, try again shortly |
| 502 | `PROVIDER_ERROR` | The payment provider returned an error, please try again |

---

#### GET /orders/:id/payment

**Check / confirm payment**

**Auth:** User (Bearer token) (buyer)

Call after the buyer returns from Paystack or signs in Xaman, and keep polling every few seconds. The server asks the provider (and, for XRP, the XRP Ledger) what actually happened; it never trusts the client. Safe to call repeatedly.

`status` is `pending_payment`, `paid`, `cancelled` or `expired`.

If money reached Paystack (or the XRP Ledger) but does **not** match the order, for example it is less than the order total, the order is never finalised automatically. The response then has `status: "pending_payment"` and `issue: "payment_mismatch"`: stop polling and tell the buyer to contact support. Admins see these in `GET /admin/payment-issues`. Note that Paystack may charge the customer **more** than the order total when its fees are passed to the customer; that is accepted, and the seller is still credited from the order total.

**Response `200`: Still waiting**

```json
{
  "success": true,
  "data": {
    "orderId": 3,
    "status": "pending_payment"
  }
}
```

**Response `200`: Paid**

```json
{
  "success": true,
  "data": {
    "orderId": 3,
    "status": "paid"
  }
}
```

---

#### GET /orders

**My orders**

**Auth:** User (Bearer token)

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "orders": [
      {
        "id": 8,
        "order_number": "AH-MVKASOFH-5FC4D8",
        "status": "expired",
        "payment_method": "paystack",
        "payment_currency": "NGN",
        "price_currency": "NGN",
        "subtotal_minor": 250050,
        "total_paid_minor": 250050,
        "created_at": "2026-10-23T01:35:20.000Z",
        "paid_at": null,
        "seller_count": 1
      }
    ],
    "page": {
      "page": 1,
      "limit": 20,
      "total": 8,
      "pages": 1
    }
  }
}
```

---

#### GET /orders/:id

**Order detail**

**Auth:** User (Bearer token) (buyer)

Includes every seller order with its items and the latest payment. Seller fee fields are hidden from buyers.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "order": {
      "id": 3,
      "order_number": "AH-MVKASO41-6F34ED",
      "buyer_id": 4,
      "university_id": 1,
      "price_currency": "NGN",
      "payment_currency": "NGN",
      "payment_method": "paystack",
      "subtotal_minor": 600100,
      "total_paid_minor": 600100,
      "fx_rate": null,
      "status": "paid",
      "paid_at": "2026-10-23T01:35:19.000Z",
      "created_at": "2026-10-23T01:35:19.000Z",
      "sellerOrders": [
        {
          "id": 5,
          "order_id": 3,
          "seller_id": 2,
          "buyer_id": 4,
          "subtotal_minor": 500100,
          "settle_currency": "NGN",
          "settle_gross_minor": 500100,
          "status": "completed",
          "pickup_point_id": null,
          "shipped_at": "2026-10-23T01:35:19.000Z",
          "delivered_at": "2026-10-23T01:35:19.000Z",
          "buyer_confirmed_at": "2026-10-23T01:35:19.000Z",
          "release_at": "2026-10-23T01:35:19.000Z",
          "completed_at": "2026-10-23T01:35:19.000Z",
          "auto_completed": 0,
          "created_at": "2026-10-23T01:35:19.000Z",
          "order_number": "AH-MVKASO41-6F34ED",
          "payment_method": "paystack",
          "payment_currency": "NGN",
          "order_status": "paid",
          "seller_name": "Seller Test",
          "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
          "buyer_name": "Buyer Test",
          "buyer_avatar": null,
          "pickup_point": null,
          "items": [
            {
              "id": 6,
              "seller_order_id": 5,
              "product_id": 1,
              "title": "iPhone 12 128GB",
              "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
              "unit_price_minor": 250050,
              "quantity": 2
            }
          ]
        }
      ],
      "payment": {
        "provider": "paystack",
        "status": "succeeded",
        "reference": "ahia_AH-MVKASO41-6F34ED_0b60e6",
        "expiresAt": "2026-10-23T02:05:19.000Z",
        "destinationTag": null,
        "txHash": null
      }
    }
  }
}
```

---

#### POST /orders/:id/cancel

**Cancel an unpaid order**

**Auth:** User (Bearer token) (buyer)

Releases the reserved stock. Paid orders cannot be cancelled this way (use a refund request).

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `INVALID_STATE` | Only unpaid orders can be cancelled |

---

#### GET /orders/seller-orders/:id

**One seller's part of my order**

**Auth:** User (Bearer token) (buyer)

Includes `refundRequests`.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "sellerOrder": {
      "id": 5,
      "order_id": 3,
      "seller_id": 2,
      "buyer_id": 4,
      "subtotal_minor": 500100,
      "settle_currency": "NGN",
      "settle_gross_minor": 500100,
      "status": "completed",
      "pickup_point_id": null,
      "shipped_at": "2026-10-23T01:35:19.000Z",
      "delivered_at": "2026-10-23T01:35:19.000Z",
      "buyer_confirmed_at": "2026-10-23T01:35:19.000Z",
      "release_at": "2026-10-23T01:35:19.000Z",
      "completed_at": "2026-10-23T01:35:19.000Z",
      "auto_completed": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "order_number": "AH-MVKASO41-6F34ED",
      "payment_method": "paystack",
      "payment_currency": "NGN",
      "order_status": "paid",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "buyer_name": "Buyer Test",
      "buyer_avatar": null,
      "pickup_point": null,
      "items": [
        {
          "id": 6,
          "seller_order_id": 5,
          "product_id": 1,
          "title": "iPhone 12 128GB",
          "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
          "unit_price_minor": 250050,
          "quantity": 2
        }
      ],
      "refundRequests": [
        {
          "id": 1,
          "reason": "damaged",
          "details": "screen cracked",
          "status": "rejected",
          "resolution_note": "Item was fine",
          "created_at": "2026-10-23T01:35:19.000Z",
          "resolved_at": "2026-10-23T01:35:19.000Z"
        }
      ]
    }
  }
}
```

---

#### POST /orders/seller-orders/:id/confirm

**Confirm receipt**

**Auth:** User (Bearer token) (buyer)

Only after the seller marks it delivered. Starts the refund window (3 days by default); the seller is paid when it ends. Without confirmation the seller is paid automatically 7 days after delivery and the buyer account is flagged.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "sellerOrder": {
      "id": 5,
      "order_id": 3,
      "seller_id": 2,
      "buyer_id": 4,
      "subtotal_minor": 500100,
      "settle_currency": "NGN",
      "settle_gross_minor": 500100,
      "status": "delivered",
      "pickup_point_id": null,
      "shipped_at": "2026-10-23T01:35:19.000Z",
      "delivered_at": "2026-10-23T01:35:19.000Z",
      "buyer_confirmed_at": "2026-10-23T01:35:19.000Z",
      "release_at": "2026-10-26T01:35:19.000Z",
      "completed_at": null,
      "auto_completed": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "order_number": "AH-MVKASO41-6F34ED",
      "payment_method": "paystack",
      "payment_currency": "NGN",
      "order_status": "paid",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "buyer_name": "Buyer Test",
      "buyer_avatar": null,
      "pickup_point": null,
      "items": [
        {
          "id": 6,
          "seller_order_id": 5,
          "product_id": 1,
          "title": "iPhone 12 128GB",
          "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
          "unit_price_minor": 250050,
          "quantity": 2
        }
      ],
      "refundRequests": []
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `INVALID_STATE` | Only unpaid orders can be cancelled |

---

#### POST /orders/seller-orders/:id/refund

**Request a refund**

**Auth:** User (Bearer token) (buyer)

Allowed while the seller order is `paid`, `shipped`, or `delivered` and the refund window is still open. Freezes the seller's payout until an admin decides.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| reason | string | yes | `not_received` \| `not_as_described` \| `damaged` \| `other` |
| details | string | no | Max 1000. |

**Example request**

```json
{
  "reason": "damaged",
  "details": "screen cracked"
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "refund": {
      "id": 1,
      "seller_order_id": 5,
      "requested_by": 4,
      "reason": "damaged",
      "details": "screen cracked",
      "status": "open",
      "resolved_by": null,
      "resolution_note": null,
      "created_at": "2026-10-23T01:35:19.000Z",
      "resolved_at": null
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `REFUND_NOT_ALLOWED` |  |
| 409 | `REFUND_WINDOW_CLOSED` | The refund window for this order has closed |

---

#### POST /orders/refunds/:id/cancel

**Withdraw my refund request**

**Auth:** User (Bearer token) (buyer)

`:id` is the refund request id. The seller order returns to its previous status.

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `ALREADY_RESOLVED` | This request is no longer open |

---


### Seller dashboard and fulfilment

#### GET /seller/summary

**Balances and pending sales**

**Auth:** User (Bearer token)

Amounts are per currency in minor units: `NGN` kobo, `CAD` cents, `XRP` drops. Money from an XRP sale is under `XRP`; money from a naira sale under `NGN`.

- `pending`: paid by the buyer, held until the refund window closes.
- `available`: released, can be withdrawn.
- `withdrawn`: attached to a payout request.
- `pendingSales`: paid orders the buyer has **not yet confirmed** (up to 50 listed).

**Response `200`**

```json
{
  "success": true,
  "data": {
    "balances": {
      "NGN": {
        "pending": 475095,
        "available": 0,
        "withdrawn": 0
      }
    },
    "pendingPayout": {
      "NGN": 475095
    },
    "availableToWithdraw": {
      "NGN": 0
    },
    "pendingSales": {
      "count": 1,
      "totalsByCurrency": {
        "NGN": 475095
      },
      "orders": [
        {
          "id": 5,
          "order_id": 3,
          "seller_id": 2,
          "buyer_id": 4,
          "subtotal_minor": 500100,
          "settle_currency": "NGN",
          "settle_gross_minor": 500100,
          "fee_bps": 500,
          "fee_minor": 25005,
          "seller_net_minor": 475095,
          "status": "paid",
          "pickup_point_id": null,
          "shipped_at": null,
          "delivered_at": null,
          "buyer_confirmed_at": null,
          "release_at": null,
          "completed_at": null,
          "auto_completed": 0,
          "created_at": "2026-10-23T01:35:19.000Z",
          "order_number": "AH-MVKASO41-6F34ED",
          "payment_method": "paystack",
          "payment_currency": "NGN",
          "order_status": "paid",
          "seller_name": "Seller Test",
          "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
          "buyer_name": "Buyer Test",
          "buyer_avatar": null,
          "pickup_point": null,
          "items": [
            {
              "id": 6,
              "seller_order_id": 5,
              "product_id": 1,
              "title": "iPhone 12 128GB",
              "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
              "unit_price_minor": 250050,
              "quantity": 2
            }
          ]
        }
      ]
    }
  }
}
```

---

#### GET /seller/orders

**Orders I need to fulfil**

**Auth:** User (Bearer token)

Unpaid and cancelled orders are never shown to sellers.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no |  |
| limit | integer | no |  |
| status | string | no | `paid` \| `shipped` \| `delivered` \| `refund_requested` \| `completed` \| `refunded` |
| awaitingConfirmation | string | no | `true` = only orders the buyer has not confirmed. |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "orders": [],
    "page": {
      "page": 1,
      "limit": 20,
      "total": 0,
      "pages": 0
    }
  }
}
```

---

#### GET /seller/orders/:id

**Seller order detail**

**Auth:** User (Bearer token) (seller)

Includes buyer name, fee and net amounts, and refund requests.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "sellerOrder": {
      "id": 5,
      "order_id": 3,
      "seller_id": 2,
      "buyer_id": 4,
      "subtotal_minor": 500100,
      "settle_currency": "NGN",
      "settle_gross_minor": 500100,
      "fee_bps": 500,
      "fee_minor": 25005,
      "seller_net_minor": 475095,
      "status": "completed",
      "pickup_point_id": null,
      "shipped_at": "2026-10-23T01:35:19.000Z",
      "delivered_at": "2026-10-23T01:35:19.000Z",
      "buyer_confirmed_at": "2026-10-23T01:35:19.000Z",
      "release_at": "2026-10-23T01:35:19.000Z",
      "completed_at": "2026-10-23T01:35:19.000Z",
      "auto_completed": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "order_number": "AH-MVKASO41-6F34ED",
      "payment_method": "paystack",
      "payment_currency": "NGN",
      "order_status": "paid",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "buyer_name": "Buyer Test",
      "buyer_avatar": null,
      "pickup_point": null,
      "items": [
        {
          "id": 6,
          "seller_order_id": 5,
          "product_id": 1,
          "title": "iPhone 12 128GB",
          "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
          "unit_price_minor": 250050,
          "quantity": 2
        }
      ],
      "refundRequests": [
        {
          "id": 1,
          "reason": "damaged",
          "details": "screen cracked",
          "status": "rejected",
          "resolution_note": "Item was fine",
          "created_at": "2026-10-23T01:35:19.000Z",
          "resolved_at": "2026-10-23T01:35:19.000Z"
        }
      ]
    }
  }
}
```

---

#### POST /seller/orders/:id/ship

**Mark as shipped**

**Auth:** User (Bearer token) (seller)

From `paid`.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "sellerOrder": {
      "id": 5,
      "order_id": 3,
      "seller_id": 2,
      "buyer_id": 4,
      "subtotal_minor": 500100,
      "settle_currency": "NGN",
      "settle_gross_minor": 500100,
      "fee_bps": 500,
      "fee_minor": 25005,
      "seller_net_minor": 475095,
      "status": "shipped",
      "pickup_point_id": null,
      "shipped_at": "2026-10-23T01:35:19.000Z",
      "delivered_at": null,
      "buyer_confirmed_at": null,
      "release_at": null,
      "completed_at": null,
      "auto_completed": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "order_number": "AH-MVKASO41-6F34ED",
      "payment_method": "paystack",
      "payment_currency": "NGN",
      "order_status": "paid",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "buyer_name": "Buyer Test",
      "buyer_avatar": null,
      "pickup_point": null,
      "items": [
        {
          "id": 6,
          "seller_order_id": 5,
          "product_id": 1,
          "title": "iPhone 12 128GB",
          "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
          "unit_price_minor": 250050,
          "quantity": 2
        }
      ],
      "refundRequests": []
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `INVALID_STATE` | Only unpaid orders can be cancelled |

---

#### POST /seller/orders/:id/deliver

**Mark as delivered**

**Auth:** User (Bearer token) (seller)

From `paid` or `shipped`. Sets `release_at` to 7 days from now (auto-payout if the buyer never confirms) and asks the buyer to confirm.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "sellerOrder": {
      "id": 5,
      "order_id": 3,
      "seller_id": 2,
      "buyer_id": 4,
      "subtotal_minor": 500100,
      "settle_currency": "NGN",
      "settle_gross_minor": 500100,
      "fee_bps": 500,
      "fee_minor": 25005,
      "seller_net_minor": 475095,
      "status": "delivered",
      "pickup_point_id": null,
      "shipped_at": "2026-10-23T01:35:19.000Z",
      "delivered_at": "2026-10-23T01:35:19.000Z",
      "buyer_confirmed_at": null,
      "release_at": "2026-10-30T01:35:19.000Z",
      "completed_at": null,
      "auto_completed": 0,
      "created_at": "2026-10-23T01:35:19.000Z",
      "order_number": "AH-MVKASO41-6F34ED",
      "payment_method": "paystack",
      "payment_currency": "NGN",
      "order_status": "paid",
      "seller_name": "Seller Test",
      "seller_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
      "buyer_name": "Buyer Test",
      "buyer_avatar": null,
      "pickup_point": null,
      "items": [
        {
          "id": 6,
          "seller_order_id": 5,
          "product_id": 1,
          "title": "iPhone 12 128GB",
          "image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
          "unit_price_minor": 250050,
          "quantity": 2
        }
      ],
      "refundRequests": []
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `INVALID_STATE` | Only unpaid orders can be cancelled |

---


### XRP wallets (Xaman)

Wallets are also saved automatically from the sender address of a successful XRP payment.

#### GET /wallets

**My connected wallets**

**Auth:** User (Bearer token)

**Response `200`**

```json
{
  "success": true,
  "data": {
    "wallets": [
      {
        "id": 1,
        "address": "rMockBuyerAccount1111111111111111",
        "connected_at": "2026-10-23T01:35:20.000Z",
        "last_used_at": "2026-10-23T01:35:20.000Z"
      }
    ]
  }
}
```

---

#### POST /wallets/xaman/connect

**Start "connect wallet"**

**Auth:** User (Bearer token)

Creates a Xaman SignIn request. Show `qrPng` on desktop or open `deeplink` on mobile.

**Response `201`**

```json
{
  "success": true,
  "data": {
    "payloadUuid": "62941e59-eb21-422a-a59e-c96b0b2c2116",
    "deeplink": "https://xumm.app/sign/62941e59-eb21-422a-a59e-c96b0b2c2116",
    "qrPng": "https://xumm.app/sign/62941e59-eb21-422a-a59e-c96b0b2c2116_q.png"
  }
}
```

---

#### GET /wallets/xaman/connect/:uuid

**Finish "connect wallet"**

**Auth:** User (Bearer token)

Poll with the `payloadUuid`. `status` is `pending`, `connected` or `failed`; when connected the wallet is saved.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "status": "connected",
    "wallets": [
      {
        "id": 2,
        "address": "rMockBuyerAccount1111111111111111",
        "connected_at": "2026-10-23T01:35:20.000Z",
        "last_used_at": "2026-10-23T01:35:20.000Z"
      }
    ]
  }
}
```

---

#### DELETE /wallets/:id

**Remove a wallet**

**Auth:** User (Bearer token)

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---


### Payout accounts and payouts

A seller withdraws the **available** balance of one currency to a saved account: bank accounts receive the campus currency (NGN/CAD), XRP addresses receive XRP. Admins send the money and mark the payout paid.

#### GET /payouts/accounts

**My payout accounts**

**Auth:** User (Bearer token)

Account numbers are masked.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "accounts": [
      {
        "id": 2,
        "type": "bank",
        "currency": "NGN",
        "isDefault": false,
        "bankName": "GTBank",
        "bankCode": null,
        "accountName": "Seller Test",
        "accountNumberMasked": "****6789",
        "xrpAddress": null,
        "xrpDestTag": null
      }
    ]
  }
}
```

---

#### POST /payouts/accounts

**Add a payout account**

**Auth:** User (Bearer token) with approved KYC

Max 5 accounts. The first account in each currency becomes the default. Bank account numbers are encrypted at rest.

Send one of the two shapes below.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| type | string | yes | `bank` \| `xrp` |
| bankName | string | no | bank only, required. 2 to 120. |
| bankCode | string | no | bank only. Max 20. |
| accountNumber | string | no | bank only, required. 6 to 20 digits. |
| accountName | string | no | bank only, required. 2 to 150. |
| address | string | no | xrp only, required. Classic `r...` address. |
| destinationTag | integer | no | xrp only. 0 to 4294967295. |

**Example request: Bank account**

```json
{
  "type": "bank",
  "bankName": "GTBank",
  "accountNumber": "0123456789",
  "accountName": "Seller Test"
}
```

**Response `201`: Bank account**

```json
{
  "success": true,
  "data": {
    "account": {
      "id": 2,
      "type": "bank",
      "currency": "NGN",
      "isDefault": true,
      "bankName": "GTBank",
      "bankCode": null,
      "accountName": "Seller Test",
      "accountNumberMasked": "****6789",
      "xrpAddress": null,
      "xrpDestTag": null
    }
  }
}
```

**Example request: XRP address**

```json
{
  "type": "xrp",
  "address": "rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe",
  "destinationTag": 123
}
```

**Response `201`: XRP address**

```json
{
  "success": true,
  "data": {
    "account": {
      "id": 1,
      "type": "xrp",
      "currency": "XRP",
      "isDefault": true,
      "bankName": null,
      "bankCode": null,
      "accountName": null,
      "accountNumberMasked": null,
      "xrpAddress": "rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe",
      "xrpDestTag": 123
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 403 | `KYC_REQUIRED` | Complete ID verification (KYC) before selling |
| 400 | `TOO_MANY_ACCOUNTS` | You can save at most 5 payout accounts |
| 400 | `VALIDATION_ERROR` | Validation failed |

---

#### POST /payouts/accounts/:id/default

**Make default**

**Auth:** User (Bearer token)

Default is per currency.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "accounts": [
      {
        "id": 3,
        "type": "bank",
        "currency": "NGN",
        "isDefault": true,
        "bankName": "Access Bank",
        "bankCode": null,
        "accountName": "Seller Test",
        "accountNumberMasked": "****3210",
        "xrpAddress": null,
        "xrpDestTag": null
      }
    ]
  }
}
```

---

#### DELETE /payouts/accounts/:id

**Delete an account**

**Auth:** User (Bearer token)

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `ACCOUNT_IN_USE` | it has payout history |

---

#### POST /payouts

**Withdraw available balance**

**Auth:** User (Bearer token) with approved KYC

Withdraws everything available in the account's currency in one payout. The funds move out of `available` immediately and the payout starts as `requested`.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| payoutAccountId | integer | yes | One of your payout accounts. |

**Example request**

```json
{
  "payoutAccountId": 1
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "payout": {
      "id": 1,
      "user_id": 3,
      "payout_account_id": 1,
      "currency": "XRP",
      "amount_minor": 950000,
      "status": "requested",
      "provider_ref": null,
      "xrp_tx_hash": null,
      "failure_reason": null,
      "requested_at": "2026-10-23T01:35:20.000Z",
      "completed_at": null
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `NOTHING_TO_WITHDRAW` | You have no available ... balance to withdraw |
| 403 | `KYC_REQUIRED` | Complete ID verification (KYC) before selling |
| 404 | `NOT_FOUND` | Product not found |

---

#### GET /payouts

**My payout history**

**Auth:** User (Bearer token)

`status`: `requested` | `processing` | `paid` | `failed` (failed funds return to available).

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "payouts": [
      {
        "id": 2,
        "currency": "NGN",
        "amount_minor": 475095,
        "status": "failed",
        "requested_at": "2026-10-23T01:35:20.000Z",
        "completed_at": "2026-10-23T01:35:20.000Z",
        "failure_reason": "Account name mismatch"
      }
    ]
  }
}
```

---


### Messaging

Threads are per **buyer + seller + product**. Real-time delivery is not implemented: poll `GET /conversations/unread-count` and the open thread.

#### POST /conversations

**Start (or reopen) a conversation**

**Auth:** User (Bearer token)

Buyers can message the seller of any product they are allowed to see. A seller can start a conversation only with a buyer who has ordered from them, and must pass `buyerId`. Returns the existing thread if there is one.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| productId | integer | yes |  |
| buyerId | integer | no | Only when you are the seller. |
| message | string | no | Optional first message, 1 to 2000. |

**Example request**

```json
{
  "productId": 1,
  "message": "Is it still available?"
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "conversation": {
      "id": 1,
      "buyer_id": 4,
      "seller_id": 2,
      "product_id": 1,
      "last_message_at": "2026-10-23T01:35:20.000Z",
      "created_at": "2026-10-23T01:35:20.000Z"
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 404 | `NOT_FOUND` | Product not found |
| 403 | `NO_ORDER_RELATION` | You can only message buyers who have ordered from you |
| 400 | `BUYER_REQUIRED` | buyerId is required when you are the seller |

---

#### GET /conversations

**My conversations**

**Auth:** User (Bearer token)

Latest activity first, with the other person, product, last message and unread count.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "conversations": [
      {
        "id": 1,
        "product_id": 1,
        "buyer_id": 4,
        "seller_id": 2,
        "last_message_at": "2026-10-23T01:35:20.000Z",
        "product_title": "iPhone 12 128GB",
        "product_image": "http://localhost:4000/uploads/products/1d4ec9c4-1cea-4d40-9e92-3ab80f9cdc83.png",
        "other_user_id": 2,
        "other_name": "Seller Test",
        "other_avatar": "http://localhost:4000/uploads/avatars/4c68311e-e1cf-4ab8-9495-8d5a64d8c54f.png",
        "last_message": "Thanks for your order!",
        "unread": 2
      }
    ]
  }
}
```

---

#### GET /conversations/unread-count

**Total unread messages**

**Auth:** User (Bearer token)

For a badge.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "unread": 1
  }
}
```

---

#### GET /conversations/:id/messages

**Messages in a thread**

**Auth:** User (Bearer token) (participant)

Oldest first. Opening a thread marks the other person's messages as read. Page backwards by passing the smallest message `id` you have as `before`.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| before | integer | no | Return messages with id lower than this. |
| limit | integer | no | Default 30, max 100. |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "messages": [
      {
        "id": 1,
        "sender_id": 4,
        "body": "Is it still available?",
        "read_at": null,
        "created_at": "2026-10-23T01:35:20.000Z"
      }
    ]
  }
}
```

---

#### POST /conversations/:id/messages

**Send a message**

**Auth:** User (Bearer token) (participant)

Rate limited to 30 per minute.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| body | string | yes | 1 to 2000 characters, trimmed. |

**Example request**

```json
{
  "body": "Yes it is"
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": 2,
      "conversation_id": 1,
      "sender_id": 2,
      "body": "Yes it is",
      "read_at": null,
      "created_at": "2026-10-23T01:35:20.000Z"
    }
  }
}
```

---


### Notifications and reports

#### GET /notifications

**My notifications**

**Auth:** User (Bearer token)

`type` examples: `new_order`, `payment_received`, `order_shipped`, `order_delivered`, `receipt_confirmed`, `payout_available`, `refund_requested`, `refund_approved`, `refund_rejected`, `payout_paid`, `payout_failed`, `kyc_approved`, `kyc_rejected`, `account_flagged`. `data` holds ids to deep-link (for example `sellerOrderId`).

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no |  |
| limit | integer | no |  |
| unread | string | no | `true` = unread only. |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "notifications": [
      {
        "id": 27,
        "type": "new_order",
        "title": "You have a new order",
        "body": "Prepare the item for delivery.",
        "data": {
          "sellerOrderId": 10
        },
        "read_at": null,
        "created_at": "2026-10-23T01:35:20.000Z"
      }
    ],
    "unread": 8
  }
}
```

---

#### POST /notifications/read

**Mark as read**

**Auth:** User (Bearer token)

Omit `ids` (or send `{}`) to mark everything read.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| ids | integer[] | no | Up to 100 notification ids. |

**Example request**

```json
{}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "unread": 0
  }
}
```

---

#### POST /reports

**Report a product, user or message**

**Auth:** User (Bearer token)

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| targetType | string | yes | `product` \| `user` \| `message` |
| targetId | integer | yes |  |
| reason | string | yes | 3 to 100. |
| details | string | no | Max 1000. |

**Example request**

```json
{
  "targetType": "product",
  "targetId": 3,
  "reason": "Suspicious listing"
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "id": 1
  }
}
```

---


### Webhooks

#### POST /webhooks/paystack

**Paystack event receiver**

**Auth:** Paystack signature (`x-paystack-signature`, HMAC SHA-512 of the raw body)

Configure this URL in the Paystack dashboard. On `charge.success` the server re-verifies the transaction with Paystack (it does not trust the webhook body), then finalises the order. Idempotent: replays are harmless. Unknown references are acknowledged and ignored.

**Response**

`200 OK` with an empty body.

Invalid signature -> `401 { "success": false, "error": { "code": "INVALID_SIGNATURE", ... } }`

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 401 | `INVALID_SIGNATURE` | Invalid signature |

---


### Admin

All admin routes require a user with `role: "admin"` (create one with `npm run create-admin`). Non-admins get `403 FORBIDDEN`.

#### GET /admin/kyc

**KYC review queue**

**Auth:** Admin

Oldest first.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| status | string | no | `pending` (default) \| `approved` \| `rejected` |
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "submissions": [
      {
        "id": 1,
        "user_id": 2,
        "id_type": "national_id",
        "status": "pending",
        "submitted_at": "2026-10-23T01:35:18.000Z",
        "reviewed_at": null,
        "display_name": "Seller Test",
        "email": "seller@t.com"
      }
    ]
  }
}
```

---

#### GET /admin/kyc/:id

**KYC submission detail**

**Auth:** Admin

Returns the decrypted ID number. Every view is written to the audit log.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "submission": {
      "id": 1,
      "userId": 2,
      "email": "seller@t.com",
      "displayName": "Seller Test",
      "idType": "national_id",
      "idNumber": "NIN-12345678901",
      "status": "pending",
      "rejectionReason": null,
      "hasSelfie": false,
      "submittedAt": "2026-10-23T01:35:18.000Z",
      "reviewedAt": null
    }
  }
}
```

---

#### GET /admin/kyc/:id/file/:which

**View the uploaded ID image**

**Auth:** Admin

`:which` is `id` or `selfie`. Streams the file (image or PDF) with `Cache-Control: private, no-store`. Fetch it with the admin's Bearer token and show it as a blob; it cannot be put directly in an `<img src>` because the token travels in a header.

**Response**

The file bytes (`image/*` or `application/pdf`).

---

#### POST /admin/kyc/:id/approve

**Approve KYC**

**Auth:** Admin

Sets the user's `kyc_status` to `approved` and notifies them.

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `KYC_ALREADY_REVIEWED` | This submission was already reviewed |

---

#### POST /admin/kyc/:id/reject

**Reject KYC**

**Auth:** Admin

The user can resubmit.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| reason | string | yes | 3 to 500. Shown to the user. |

**Example request**

```json
{
  "reason": "Blurry photo"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `KYC_ALREADY_REVIEWED` | This submission was already reviewed |

---

#### POST /admin/categories

**Create a category**

**Auth:** Admin

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| name | string | yes | 2 to 100. The slug is generated. |
| parentId | integer \| null | no | Makes it a sub-category. |
| icon | string | no |  |
| position | integer | no | Sort order. |

**Example request**

```json
{
  "name": "Gadgets",
  "parentId": 1,
  "position": 5
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "category": {
      "id": 17,
      "parent_id": 1,
      "name": "Gadgets",
      "slug": "gadgets",
      "icon": null,
      "position": 5
    }
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `CONFLICT` | That university already exists |

---

#### PATCH /admin/categories/:id

**Edit a category**

**Auth:** Admin

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| name | string | no |  |
| parentId | integer \| null | no |  |
| icon | string | no |  |
| position | integer | no |  |

**Example request**

```json
{
  "name": "Gadgets & Gear"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "category": {
      "id": 17,
      "parent_id": 1,
      "name": "Gadgets & Gear",
      "slug": "gadgets",
      "icon": null,
      "position": 5
    }
  }
}
```

---

#### POST /admin/universities

**Add a university to the bank**

**Auth:** Admin

Currency comes from the country.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| countryCode | string | yes | 2 letters, e.g. `NG`, `CA`. Must exist in `countries`. |
| name | string | yes | 3 to 200. |
| shortName | string | no | Max 30. |
| city | string | no | Max 100. |

**Example request**

```json
{
  "countryCode": "ca",
  "name": "McGill University",
  "shortName": "McGill",
  "city": "Montreal"
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "id": 6
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 400 | `INVALID_COUNTRY` | Unknown country code |
| 409 | `CONFLICT` | That university already exists |

---

#### PATCH /admin/universities/:id

**Activate / deactivate a university**

**Auth:** Admin

Inactive universities disappear from registration (existing users are unaffected).

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| active | boolean | yes |  |

**Example request**

```json
{
  "active": false
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---

#### POST /admin/pickup-points

**Add a campus pickup point**

**Auth:** Admin

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| universityId | integer | yes |  |
| name | string | yes | 2 to 150. |
| description | string | no | Max 300. |

**Example request**

```json
{
  "universityId": 1,
  "name": "Library Steps",
  "description": "Behind the main library"
}
```

**Response `201`**

```json
{
  "success": true,
  "data": {
    "id": 6
  }
}
```

---

#### PATCH /admin/products/:id

**Moderate a product**

**Auth:** Admin

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| status | string | yes | `active` \| `removed` |

**Example request**

```json
{
  "status": "removed"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---

#### GET /admin/payment-issues

**Payments that need manual attention**

**Auth:** Admin

Newest first. `payment.problem`: money arrived but does not match the order (for example underpaid); `payment.late`: a payment arrived after the order had already expired. Refund or reconcile these by hand. `entity_id` is the order id and `meta.reason` explains the mismatch.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "issues": [
      {
        "id": 22,
        "actor_id": null,
        "action": "payment.problem",
        "entity_type": "order",
        "entity_id": 8,
        "meta": {
          "paymentId": 8,
          "reason": "paid 250049 NGN (requested 250050), expected 250050 NGN"
        },
        "created_at": "2026-10-23T01:35:20.000Z"
      }
    ]
  }
}
```

---

#### GET /admin/refunds

**Refund requests**

**Auth:** Admin

Oldest first.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| status | string | no | `open` (default) \| `approved` \| `rejected` \| `cancelled` |
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "refunds": [
      {
        "id": 1,
        "seller_order_id": 5,
        "reason": "damaged",
        "details": "screen cracked",
        "status": "open",
        "created_at": "2026-10-23T01:35:19.000Z",
        "settle_currency": "NGN",
        "settle_gross_minor": 500100,
        "order_id": 3,
        "buyer_name": "Buyer Test",
        "seller_name": "Seller Test"
      }
    ]
  }
}
```

---

#### POST /admin/refunds/:id/approve

**Approve a refund**

**Auth:** Admin

The seller's held money and the platform fee are reversed, and the buyer is owed what they paid for that seller's part. **Naira** payments are refunded automatically through Paystack (`autoRefunded: true`). **XRP** refunds are not sent automatically: send the XRP yourself, then call `mark-paid`.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| note | string | no | Max 500. |

**Example request**

```json
{}
```

**Response `200`**

```json
{
  "success": true,
  "data": {
    "autoRefunded": true
  }
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `ALREADY_RESOLVED` | This request is no longer open |

---

#### POST /admin/refunds/:id/reject

**Reject a refund**

**Auth:** Admin

The seller order returns to its previous status and, if it was delivered, is released to the seller on the next job run (within a minute).

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| note | string | no | Max 500. Shown to the buyer. |

**Example request**

```json
{
  "note": "Item was fine"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `ALREADY_RESOLVED` | This request is no longer open |

---

#### POST /admin/refunds/:id/mark-paid

**Record a manual refund as sent**

**Auth:** Admin

For approved refunds still pending (XRP).

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| txHash | string | no | Max 100. Saved in the audit log. |

**Example request**

```json
{
  "txHash": "F00DBABE"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `INVALID_STATE` | Only unpaid orders can be cancelled |

---

#### GET /admin/payouts

**Payout queue**

**Auth:** Admin

Includes the destination (decrypted bank account number or XRP address and tag) so it can be paid.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| status | string | no | `requested` (default) \| `processing` \| `paid` \| `failed` |
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "payouts": [
      {
        "id": 1,
        "user_id": 3,
        "currency": "XRP",
        "amount_minor": 950000,
        "status": "requested",
        "requested_at": "2026-10-23T01:35:20.000Z",
        "display_name": "Seller2 Test",
        "email": "seller2@t.com",
        "account_type": "xrp",
        "bank_name": null,
        "bank_code": null,
        "account_name": null,
        "xrp_address": "rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe",
        "xrp_dest_tag": 123,
        "accountNumber": null
      }
    ]
  }
}
```

---

#### POST /admin/payouts/:id/processing

**Mark payout as processing**

**Auth:** Admin

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `INVALID_STATE` | Only unpaid orders can be cancelled |

---

#### POST /admin/payouts/:id/paid

**Mark payout as paid**

**Auth:** Admin

Notifies the seller.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| providerRef | string | no | Bank / provider reference. |
| xrpTxHash | string | no | For XRP payouts. |

**Example request**

```json
{
  "xrpTxHash": "ABC123"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `INVALID_STATE` | Only unpaid orders can be cancelled |

---

#### POST /admin/payouts/:id/fail

**Mark payout as failed**

**Auth:** Admin

The funds return to the seller's `available` balance and they are notified.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| reason | string | yes | 3 to 300. Shown to the seller. |

**Example request**

```json
{
  "reason": "Account name mismatch"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

**Errors**

| HTTP | Code | When / message |
|---|---|---|
| 409 | `INVALID_STATE` | Only unpaid orders can be cancelled |

---

#### GET /admin/reports

**User reports**

**Auth:** Admin

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| status | string | no | `open` (default) \| `reviewed` \| `dismissed` |
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "reports": [
      {
        "id": 1,
        "reporter_id": 4,
        "target_type": "product",
        "target_id": 3,
        "reason": "Suspicious listing",
        "details": null,
        "status": "open",
        "created_at": "2026-10-23T01:35:20.000Z",
        "reporter_name": "Buyer Test"
      }
    ]
  }
}
```

---

#### PATCH /admin/reports/:id

**Update a report**

**Auth:** Admin

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| status | string | yes | `reviewed` \| `dismissed` |

**Example request**

```json
{
  "status": "reviewed"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---

#### GET /admin/flags

**Flagged users**

**Auth:** Admin

Buyers who did not confirm receipt in time (and other flags). Unresolved only unless `all=true`.

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| all | string | no | `true` to include resolved. |
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "flags": [
      {
        "id": 1,
        "user_id": 4,
        "seller_order_id": 7,
        "reason": "no_receipt_confirmation",
        "note": "Did not confirm receipt in time; seller was paid automatically.",
        "created_at": "2026-10-23T01:35:20.000Z",
        "resolved_at": null,
        "display_name": "Buyer Test",
        "email": "buyer@t.com"
      }
    ]
  }
}
```

---

#### POST /admin/flags/:id/resolve

**Resolve a flag**

**Auth:** Admin

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---

#### GET /admin/users

**Search users**

**Auth:** Admin

**Query parameters**

| Name | Type | Required | Notes |
|---|---|---|---|
| q | string | no | Matches email or display name. |
| page | integer | no |  |
| limit | integer | no |  |

**Response `200`**

```json
{
  "success": true,
  "data": {
    "users": [
      {
        "id": 3,
        "email": "seller2@t.com",
        "phone": null,
        "role": "user",
        "status": "active",
        "kyc_status": "approved",
        "university_id": 1,
        "created_at": "2026-10-23T01:35:17.000Z",
        "display_name": "Seller2 Test"
      }
    ]
  }
}
```

---

#### PATCH /admin/users/:id/status

**Suspend / reactivate a user**

**Auth:** Admin

Suspending also revokes all of the user's sessions. You cannot change your own status.

**Request body** (`application/json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| status | string | yes | `active` \| `suspended` |

**Example request**

```json
{
  "status": "suspended"
}
```

**Response `200`**

```json
{
  "success": true,
  "data": null
}
```

---


### Testing helpers (mock mode only)

These routes exist **only** when `PAYMENTS_MOCK=true` (refused in production). They simulate the buyer paying or signing so you can build the checkout UI without Paystack or Xaman.

#### POST /dev/mock-pay/:reference

**Pretend the buyer paid on Paystack**

**Auth:** Public

`:reference` is `payment.reference` from checkout. Then call `GET /orders/:id/payment`. Optional query `paidMinor` (kobo) simulates Paystack charging a different amount, e.g. the order total plus fees, or less than the total.

**Response `200`**

```json
{
  "success": true,
  "data": {
    "paid": true
  }
}
```

---

#### POST /dev/mock-sign/:uuid

**Pretend the buyer signed in Xaman**

**Auth:** Public

`:uuid` is `payment.xaman.payloadUuid` (or a wallet-connect `payloadUuid`).

**Response `200`**

```json
{
  "success": true,
  "data": {
    "txid": "MOCK1AAB35BBC7FDCA46A8FC66483D7FD160594A6931CE865478D8700129688F"
  }
}
```

---


## 6. Error codes

Every error response has `success: false` and an `error.code`. This table is generated from the source code, so it is complete. A code can appear with more than one HTTP status when it is used in different situations.

| Code | HTTP | Example message |
|---|---|---|
| `ACCOUNT_EXISTS` | 409 | Email or phone already in use |
| `ACCOUNT_IN_USE` | 409 | This account has payout history and cannot be deleted |
| `ACCOUNT_SUSPENDED` | 403 | This account is suspended |
| `ACCOUNT_UNAVAILABLE` | 401 | Account unavailable |
| `ALREADY_RESOLVED` | 409 | This request is no longer open |
| `ALREADY_REVIEWED` | 409 | You already reviewed this product for this order |
| `ALREADY_VERIFIED` | 400 | Email is already verified |
| `BAD_REQUEST` | 400 | You cannot change your own status |
| `BUYER_REQUIRED` | 400 | buyerId is required when you are the seller |
| `CART_EMPTY` | 400 | Your cart is empty |
| `CONFLICT` | 409 | That university already exists |
| `DUPLICATE` | 409 | That record already exists |
| `EMAIL_NOT_VERIFIED` | 403 | Verify your email first |
| `EMAIL_TAKEN` | 409 | An account with this email already exists |
| `FILE_REQUIRED` | 400 | Upload a photo or scan of your ID in the "idFile" field |
| `FILE_TOO_LARGE` | 413 | File too large (max 5MB) |
| `FORBIDDEN` | 403 | Insufficient permissions |
| `IMAGE_REQUIRED` | 400 | Add at least one image before publishing |
| `INSUFFICIENT_STOCK` | 400 / 409 | Only ... in stock |
| `INTERNAL_ERROR` | 500 | Something went wrong |
| `INVALID_CATEGORY` | 400 | Category not found |
| `INVALID_COUNTRY` | 400 | Unknown country code |
| `INVALID_CREDENTIALS` | 401 | Invalid email or password |
| `INVALID_JSON` | 400 | Malformed JSON body |
| `INVALID_KEY` | 400 | Invalid file key |
| `INVALID_PICKUP_POINT` | 400 | Pickup point not found at your university |
| `INVALID_SIGNATURE` | 401 | Invalid signature |
| `INVALID_STATE` | 409 | Only unpaid orders can be cancelled |
| `INVALID_UNIVERSITY` | 400 | Selected university is not available |
| `ITEM_UNAVAILABLE` | 409 | "..." is no longer available |
| `KYC_ALREADY_APPROVED` | 409 | You are already verified |
| `KYC_ALREADY_REVIEWED` | 409 | This submission was already reviewed |
| `KYC_PENDING` | 409 | Your verification is already under review |
| `KYC_REQUIRED` | 403 | Complete ID verification (KYC) before selling |
| `LINK_INVALID` | 400 | This verification link is invalid or has expired |
| `NO_ORDER_RELATION` | 403 | You can only message buyers who have ordered from you |
| `NOT_FOUND` | 404 | Product not found |
| `NOT_IMPLEMENTED` | 501 | Unsupported payment provider |
| `NOT_REVIEWABLE` | 403 | You can only review products from your own delivered orders |
| `NOTHING_TO_WITHDRAW` | 400 | You have no available ... balance to withdraw |
| `OWN_PRODUCT` | 400 | You cannot buy your own product |
| `PAYLOAD_TOO_LARGE` | 413 | Request body too large |
| `PAYMENT_METHOD_UNAVAILABLE` | 400 | Card payments in CAD are not available yet. Pay with XRP instead. |
| `PAYMENTS_UNAVAILABLE` | 503 | Naira payments are not configured |
| `PHONE_TAKEN` | 409 | An account with this phone number already exists |
| `PRODUCT_REMOVED` | 400 | This listing was removed |
| `PROVIDER_ERROR` | 502 | The payment provider returned an error, please try again |
| `RATE_LIMITED` | 429 | Too many requests, slow down |
| `RATE_UNAVAILABLE` | 503 | XRP price is temporarily unavailable, try again shortly |
| `REFRESH_EXPIRED` | 401 | Session expired, please log in again |
| `REFRESH_INVALID` | 401 | Invalid refresh token |
| `REFRESH_MISSING` | 401 | Refresh token missing |
| `REFRESH_REUSED` | 401 | Session expired, please log in again |
| `REFUND_NOT_ALLOWED` | 409 |  |
| `REFUND_WINDOW_CLOSED` | 409 | The refund window for this order has closed |
| `ROUTE_NOT_FOUND` | 404 | Route ... ... not found |
| `TOKEN_EXPIRED` | 401 | Access token expired |
| `TOKEN_INVALID` | 401 | Malformed Authorization header |
| `TOO_MANY_ACCOUNTS` | 400 | You can save at most 5 payout accounts |
| `TOO_MANY_IMAGES` | 400 | A listing can have at most ... images |
| `TX_ALREADY_USED` | 409 | This transaction was already used for another order |
| `UNAUTHORIZED` | 401 |  |
| `UNSUPPORTED_FILE` | 400 | Unsupported file type. Allowed: ... |
| `UPLOAD_ERROR` | 400 | Upload error: ... |
| `VALIDATION_ERROR` | 400 | Validation failed |

General errors that can come from any endpoint: `UNAUTHORIZED`, `TOKEN_EXPIRED`, `TOKEN_INVALID`, `ACCOUNT_UNAVAILABLE` (401); `FORBIDDEN` (403); `VALIDATION_ERROR` (400); `RATE_LIMITED` (429); `INTERNAL_ERROR` (500, safe to show a generic message).
