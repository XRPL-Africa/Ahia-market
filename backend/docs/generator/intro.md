# Ahia API Reference

REST + JSON API for the Ahia student marketplace. This reference was generated from the running API: **every response example below is a real response captured by the end-to-end test suite**, not hand-written.

**Base URL:** `{API_URL}/api/v1` (local: `http://localhost:4000/api/v1`)
Public product and avatar images are served from `{API_URL}/uploads/...`.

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

{{ERROR:VALIDATION_ERROR}}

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
