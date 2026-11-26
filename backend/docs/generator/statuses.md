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
