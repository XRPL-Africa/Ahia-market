// Hand-written descriptions. Response examples are NOT written here: they come from tests/e2e.mjs recordings.
export const PUB = "Public";
export const OPT = "Optional token (guests allowed)";
export const USR = "User (Bearer token)";
export const VER = "User with verified email";
export const SEL = "Seller (verified email + approved KYC)";
export const ADM = "Admin";

export const modules = [];
const mod = (title, intro, endpoints) => modules.push({ title, intro, endpoints });
const e = (method, path, o) => ({ method, path, ...o });

// field helper: [name, type, required?, description]
const Y = "yes", N = "no";

mod("Auth", "Register, log in, keep the session alive, verify email, reset password. Access tokens last 15 minutes; the refresh token lives in an httpOnly cookie named `ahia_rt` (path `/api/v1/auth`), so browser calls to `/auth/refresh` and `/auth/logout` need `credentials: 'include'`.", [
  e("POST", "/auth/register", { auth: PUB, summary: "Create an account", desc: "The user picks a university from `GET /universities`. Country and base currency are attached from that university on the server; the client cannot choose them. Logs the user in immediately (sets the refresh cookie) and sends a verification email.",
    body: [["email","string",Y,"Valid email, max 255. Trimmed and lowercased."],["password","string",Y,"8 to 72 characters, at least one letter and one number."],["firstName","string",Y,"1 to 80 characters."],["lastName","string",Y,"1 to 80 characters."],["phone","string",N,"7 to 15 digits, optional leading `+`. Spaces, dashes and brackets are stripped. Empty string is treated as omitted."],["universityId","integer",Y,"Must be an active university."]],
    errors: ["400 VALIDATION_ERROR","400 INVALID_UNIVERSITY","409 EMAIL_TAKEN","409 PHONE_TAKEN","429 RATE_LIMITED"] }),
  e("POST", "/auth/login", { auth: PUB, summary: "Log in", desc: "Returns the user and an access token, and sets the refresh cookie.",
    body: [["email","string",Y,"Case-insensitive."],["password","string",Y,""]], errors: ["401 INVALID_CREDENTIALS (same message for unknown email and wrong password)","403 ACCOUNT_SUSPENDED"] }),
  e("POST", "/auth/refresh", { auth: "Refresh cookie `ahia_rt`", summary: "Get a new access token", desc: "No body. Rotates the refresh token: the response sets a new cookie and the old one stops working. Replaying an old refresh token revokes every session of that user (`REFRESH_REUSED`). Call this when you get `401 TOKEN_EXPIRED`.",
    errors: ["401 REFRESH_MISSING","401 REFRESH_INVALID","401 REFRESH_EXPIRED","401 REFRESH_REUSED","401 ACCOUNT_UNAVAILABLE"] }),
  e("POST", "/auth/logout", { auth: "Refresh cookie (optional)", summary: "Log out this device", desc: "Revokes the refresh token in the cookie and clears it. Always succeeds." }),
  e("POST", "/auth/logout-all", { auth: USR, summary: "Log out everywhere", desc: "Revokes every refresh token for the user." }),
  e("GET", "/auth/me", { auth: USR, summary: "Current user", desc: "Same shape as `GET /users/me`." }),
  e("POST", "/auth/verify-email", { auth: PUB, summary: "Confirm email address", desc: "The `token` comes from the link emailed at registration: `CLIENT_URL/verify-email?token=...`. Links last 24 hours and work once.",
    body: [["token","string",Y,"10 to 200 characters."]], errors: ["400 LINK_INVALID"] }),
  e("POST", "/auth/resend-verification", { auth: USR, summary: "Send a new verification email", desc: "Invalidates older links.", errors: ["400 ALREADY_VERIFIED"] }),
  e("POST", "/auth/forgot-password", { auth: PUB, summary: "Request a password reset email", desc: "Always returns 200 with the same message, whether or not the email is registered. The link lasts 1 hour.",
    body: [["email","string",Y,""]] }),
  e("POST", "/auth/reset-password", { auth: PUB, summary: "Set a new password", desc: "Works once. All sessions are revoked, so the user must log in again.",
    body: [["token","string",Y,"From the reset email link."],["password","string",Y,"Same rules as registration."]], errors: ["400 LINK_INVALID"] }),
]);

mod("Profile", "", [
  e("GET", "/users/me", { auth: USR, summary: "Get my profile", desc: "Includes university, country and base `currency` (NGN or CAD), `kyc_status` and `email_verified_at`." }),
  e("PATCH", "/users/me", { auth: USR, summary: "Update my profile", desc: "Send only the fields you want to change (at least one). Email cannot be changed here.",
    body: [["firstName","string",N,"1 to 80."],["lastName","string",N,"1 to 80."],["displayName","string",N,"1 to 100. Shown to other users."],["bio","string | null",N,"Max 500."],["campusLocation","string | null",N,"Max 150, e.g. a hostel name."],["phone","string | null",N,"Same format as registration. Must be unique."]],
    errors: ["409 PHONE_TAKEN"] }),
  e("POST", "/users/me/avatar", { auth: USR, summary: "Upload profile picture", desc: "`multipart/form-data`.", multipart: [["avatar","file",Y,"jpg, png or webp, max 5 MB. Content is checked by file signature, not by the name or mime type the client sends."]], errors: ["400 FILE_REQUIRED","400 UNSUPPORTED_FILE","413 FILE_TOO_LARGE"] }),
  e("POST", "/users/me/change-password", { auth: USR, summary: "Change password", desc: "Revokes all sessions, so log the user in again afterwards.",
    body: [["currentPassword","string",Y,""],["newPassword","string",Y,"Same rules as registration."]], errors: ["401 INVALID_CREDENTIALS"] }),
]);

mod("Campus data", "", [
  e("GET", "/universities", { auth: PUB, summary: "University list for the registration form", desc: "Active universities only, each with its country and base currency." }),
  e("GET", "/pickup-points", { auth: USR, summary: "Campus meetup spots", desc: "Pickup points for the logged-in user's university. Pass an `id` as `pickupPointId` at checkout." }),
  e("GET", "/categories", { auth: PUB, summary: "Category tree", desc: "Top-level categories with nested `children`." }),
]);

mod("KYC (ID verification)", "A user must have an **approved** KYC before they can create listings or add payout accounts. ID files are stored privately and never served publicly; only admins can view them.", [
  e("POST", "/kyc", { auth: VER, summary: "Submit ID for verification", desc: "`multipart/form-data`. Moves `kyc_status` to `pending`. Cannot be submitted again while pending or after approval; after a rejection the user can resubmit.",
    multipart: [["idType","string",Y,"`national_id` | `passport` | `drivers_license` | `student_id` | `voters_card`"],["idNumber","string",Y,"4 to 40 characters. Encrypted at rest."],["idFile","file",Y,"jpg, png, webp or pdf, max 5 MB."],["selfie","file",N,"jpg, png or webp, max 5 MB."]],
    errors: ["403 EMAIL_NOT_VERIFIED","409 KYC_PENDING","409 KYC_ALREADY_APPROVED","400 FILE_REQUIRED","400 UNSUPPORTED_FILE"] }),
  e("GET", "/kyc/status", { auth: USR, summary: "My verification status", desc: "`kycStatus` is `none | pending | approved | rejected`. `latestSubmission.rejection_reason` explains a rejection." }),
]);

mod("Products", "**Visibility rule:** guests browse products from every university. A logged-in user only ever sees products from their own university (another university's product returns `404`). Prices are integers in minor units (kobo / cents) in the seller's campus currency.", [
  e("GET", "/products", { auth: OPT, summary: "Browse / search products", desc: "Only `active` products. The response `scope` is `all_universities` for guests and `my_university` for logged-in users.",
    query: [["page","integer",N,"Default 1."],["limit","integer",N,"Default 20, max 50."],["q","string",N,"Matches title and description."],["category","integer",N,"Category id; includes its sub-categories."],["minPrice","number",N,"In major units (e.g. 2500.50)."],["maxPrice","number",N,"In major units."],["condition","string",N,"`new` | `like_new` | `used` | `refurbished`"],["sort","string",N,"`newest` (default) | `price_asc` | `price_desc`"],["university","integer",N,"Guests only: filter to one university. Ignored when logged in."]] }),
  e("GET", "/products/mine", { auth: USR, summary: "My listings", desc: "Includes drafts. Defaults to draft, active and sold_out.", query: [["page","integer",N,""],["limit","integer",N,""],["status","string",N,"`draft` | `active` | `sold_out` | `removed`"]] }),
  e("GET", "/products/:id", { auth: OPT, summary: "Product detail", desc: "Includes images, seller name, seller rating and review count. Draft and removed products are visible only to their seller and admins. Counts a view.", errors: ["404 NOT_FOUND"] }),
  e("POST", "/products", { auth: SEL, summary: "Create a listing (as draft)", desc: "The product is stored with the seller's `university_id` and `currency`. Add images, then publish with `PATCH` `status: \"active\"`.",
    body: [["title","string",Y,"3 to 200."],["description","string",N,"Max 5000."],["price","number",Y,"Major units, greater than 0, max 2 decimal places (2500.50 is stored as 250050)."],["categoryId","integer",Y,"Existing category."],["condition","string",N,"`new` | `like_new` | `used` (default) | `refurbished`"],["stock","integer",N,"1 to 10000. Default 1."]],
    errors: ["403 KYC_REQUIRED","403 EMAIL_NOT_VERIFIED","400 INVALID_CATEGORY","400 VALIDATION_ERROR"] }),
  e("PATCH", "/products/:id", { auth: USR + " (owner)", summary: "Edit a listing / publish / unpublish", desc: "Send only changed fields. Publishing (`status: \"active\"`) needs at least one image. Setting `stock: 0` on an active product makes it `sold_out`; raising stock on a sold_out product makes it `active` again.",
    body: [["title","string",N,""],["description","string",N,""],["price","number",N,""],["categoryId","integer",N,""],["condition","string",N,""],["stock","integer",N,"0 to 10000."],["status","string",N,"`draft` | `active` | `removed`"]],
    errors: ["400 IMAGE_REQUIRED","400 PRODUCT_REMOVED","404 NOT_FOUND"] }),
  e("DELETE", "/products/:id", { auth: USR + " (owner)", summary: "Remove a listing", desc: "Soft delete (`status: removed`). Existing orders keep their snapshot of the item." }),
  e("POST", "/products/:id/images", { auth: USR + " (owner)", summary: "Upload product images", desc: "`multipart/form-data`. A listing can have at most 6 images in total; the first one is the cover.",
    multipart: [["images","file[]",Y,"One or more files, jpg/png/webp, max 5 MB each."]], errors: ["400 TOO_MANY_IMAGES","400 UNSUPPORTED_FILE","400 FILE_REQUIRED"] }),
  e("DELETE", "/products/:id/images/:imageId", { auth: USR + " (owner)", summary: "Delete a product image", desc: "" }),
]);

mod("Reviews", "Only a buyer whose order containing the product is `delivered` or `completed` can review it, once per order item.", [
  e("GET", "/products/:id/reviews", { auth: PUB, summary: "Reviews for a product", desc: "", query: [["page","integer",N,""],["limit","integer",N,""]] }),
  e("POST", "/products/:id/reviews", { auth: USR, summary: "Review a purchased product", desc: "",
    body: [["sellerOrderId","integer",Y,"The seller order that contained this product (from your order)."],["rating","integer",Y,"1 to 5."],["body","string",N,"Max 1000."]], errors: ["403 NOT_REVIEWABLE","409 ALREADY_REVIEWED"] }),
]);

mod("Cart and wishlist", "The cart only accepts products from the user's own university and never your own products. Each cart item reports an `issue` (`null`, `unavailable` or `insufficient_stock`); items with an issue are excluded from totals and block checkout until removed.", [
  e("GET", "/cart", { auth: USR, summary: "Get my cart", desc: "Grouped by seller, because delivery, escrow and refunds are per seller." }),
  e("POST", "/cart/items", { auth: USR, summary: "Add to cart", desc: "Adds to the existing quantity. Returns the whole cart.",
    body: [["productId","integer",Y,""],["quantity","integer",N,"1 to 100. Default 1."]], errors: ["400 OWN_PRODUCT","400 INSUFFICIENT_STOCK","404 NOT_FOUND"] }),
  e("PATCH", "/cart/items/:productId", { auth: USR, summary: "Set quantity", desc: "Replaces the quantity.", body: [["quantity","integer",Y,"1 to 100."]], errors: ["400 INSUFFICIENT_STOCK","404 NOT_FOUND"] }),
  e("DELETE", "/cart/items/:productId", { auth: USR, summary: "Remove an item", desc: "" }),
  e("DELETE", "/cart", { auth: USR, summary: "Empty the cart", desc: "" }),
  e("GET", "/wishlist", { auth: USR, summary: "My wishlist", desc: "" }),
  e("POST", "/wishlist/:productId", { auth: USR, summary: "Add to wishlist", desc: "Same visibility rules as browsing (404 for another university's product)." }),
  e("DELETE", "/wishlist/:productId", { auth: USR, summary: "Remove from wishlist", desc: "" }),
]);

mod("Checkout and orders (buyer)", "An **order** is one checkout. It is split into one **seller order** per seller; each seller order has its own status, delivery, refund window and payout. See *Statuses* for the lifecycle.", [
  e("POST", "/orders/checkout", { auth: VER, summary: "Check out the cart", desc: "Reserves stock (30 minutes for naira, 5 minutes for an XRP quote) and starts the payment. A buyer has one open checkout at a time: starting a new one cancels any earlier unpaid order.\n\n- `paymentMethod: \"fiat\"` pays in the campus currency. Only **NGN (Paystack)** is available today; CAD campuses get `PAYMENT_METHOD_UNAVAILABLE`.\n- `paymentMethod: \"xrp\"` pays with Xaman. The price is quoted in XRP at the current rate; `amountDrops` is exact (1 XRP = 1,000,000 drops) and `destinationTag` equals the order id.\n\nAfter paying, poll `GET /orders/:id/payment`.",
    body: [["paymentMethod","string",Y,"`fiat` | `xrp`"],["pickupPointId","integer",N,"A pickup point at your university."]],
    samples: [["Naira via Paystack","POST /orders/checkout#fiat"],["XRP via Xaman","POST /orders/checkout#xrp"]],
    errors: ["400 CART_EMPTY","400 PAYMENT_METHOD_UNAVAILABLE","400 INVALID_PICKUP_POINT","409 ITEM_UNAVAILABLE","409 INSUFFICIENT_STOCK","403 EMAIL_NOT_VERIFIED","503 PAYMENTS_UNAVAILABLE","503 RATE_UNAVAILABLE","502 PROVIDER_ERROR"] }),
  e("GET", "/orders/:id/payment", { auth: USR + " (buyer)", summary: "Check / confirm payment", desc: "Call after the buyer returns from Paystack or signs in Xaman, and keep polling every few seconds. The server asks the provider (and, for XRP, the XRP Ledger) what actually happened; it never trusts the client. Safe to call repeatedly.\n\n`status` is `pending_payment`, `paid`, `cancelled` or `expired`.\n\nIf money reached Paystack (or the XRP Ledger) but does **not** match the order, for example it is less than the order total, the order is never finalised automatically. The response then has `status: \"pending_payment\"` and `issue: \"payment_mismatch\"`: stop polling and tell the buyer to contact support. Admins see these in `GET /admin/payment-issues`. Note that Paystack may charge the customer **more** than the order total when its fees are passed to the customer; that is accepted, and the seller is still credited from the order total.",
    samples: [["Still waiting","GET /orders/:id/payment#pending_payment"],["Paid","GET /orders/:id/payment#paid"]] }),
  e("GET", "/orders", { auth: USR, summary: "My orders", desc: "", query: [["page","integer",N,""],["limit","integer",N,""]] }),
  e("GET", "/orders/:id", { auth: USR + " (buyer)", summary: "Order detail", desc: "Includes every seller order with its items and the latest payment. Seller fee fields are hidden from buyers." }),
  e("POST", "/orders/:id/cancel", { auth: USR + " (buyer)", summary: "Cancel an unpaid order", desc: "Releases the reserved stock. Paid orders cannot be cancelled this way (use a refund request).", errors: ["409 INVALID_STATE"] }),
  e("GET", "/orders/seller-orders/:id", { auth: USR + " (buyer)", summary: "One seller's part of my order", desc: "Includes `refundRequests`." }),
  e("POST", "/orders/seller-orders/:id/confirm", { auth: USR + " (buyer)", summary: "Confirm receipt", desc: "Only after the seller marks it delivered. Starts the refund window (3 days by default); the seller is paid when it ends. Without confirmation the seller is paid automatically 7 days after delivery and the buyer account is flagged.", errors: ["409 INVALID_STATE"] }),
  e("POST", "/orders/seller-orders/:id/refund", { auth: USR + " (buyer)", summary: "Request a refund", desc: "Allowed while the seller order is `paid`, `shipped`, or `delivered` and the refund window is still open. Freezes the seller's payout until an admin decides.",
    body: [["reason","string",Y,"`not_received` | `not_as_described` | `damaged` | `other`"],["details","string",N,"Max 1000."]], errors: ["409 REFUND_NOT_ALLOWED","409 REFUND_WINDOW_CLOSED"] }),
  e("POST", "/orders/refunds/:id/cancel", { auth: USR + " (buyer)", summary: "Withdraw my refund request", desc: "`:id` is the refund request id. The seller order returns to its previous status.", errors: ["409 ALREADY_RESOLVED"] }),
]);

mod("Seller dashboard and fulfilment", "", [
  e("GET", "/seller/summary", { auth: USR, summary: "Balances and pending sales", desc: "Amounts are per currency in minor units: `NGN` kobo, `CAD` cents, `XRP` drops. Money from an XRP sale is under `XRP`; money from a naira sale under `NGN`.\n\n- `pending`: paid by the buyer, held until the refund window closes.\n- `available`: released, can be withdrawn.\n- `withdrawn`: attached to a payout request.\n- `pendingSales`: paid orders the buyer has **not yet confirmed** (up to 50 listed)." }),
  e("GET", "/seller/orders", { auth: USR, summary: "Orders I need to fulfil", desc: "Unpaid and cancelled orders are never shown to sellers.", query: [["page","integer",N,""],["limit","integer",N,""],["status","string",N,"`paid` | `shipped` | `delivered` | `refund_requested` | `completed` | `refunded`"],["awaitingConfirmation","string",N,"`true` = only orders the buyer has not confirmed."]] }),
  e("GET", "/seller/orders/:id", { auth: USR + " (seller)", summary: "Seller order detail", desc: "Includes buyer name, fee and net amounts, and refund requests." }),
  e("POST", "/seller/orders/:id/ship", { auth: USR + " (seller)", summary: "Mark as shipped", desc: "From `paid`.", errors: ["409 INVALID_STATE"] }),
  e("POST", "/seller/orders/:id/deliver", { auth: USR + " (seller)", summary: "Mark as delivered", desc: "From `paid` or `shipped`. Sets `release_at` to 7 days from now (auto-payout if the buyer never confirms) and asks the buyer to confirm.", errors: ["409 INVALID_STATE"] }),
]);

mod("XRP wallets (Xaman)", "Wallets are also saved automatically from the sender address of a successful XRP payment.", [
  e("GET", "/wallets", { auth: USR, summary: "My connected wallets", desc: "" }),
  e("POST", "/wallets/xaman/connect", { auth: USR, summary: "Start \"connect wallet\"", desc: "Creates a Xaman SignIn request. Show `qrPng` on desktop or open `deeplink` on mobile." }),
  e("GET", "/wallets/xaman/connect/:uuid", { auth: USR, summary: "Finish \"connect wallet\"", desc: "Poll with the `payloadUuid`. `status` is `pending`, `connected` or `failed`; when connected the wallet is saved." }),
  e("DELETE", "/wallets/:id", { auth: USR, summary: "Remove a wallet", desc: "" }),
]);

mod("Payout accounts and payouts", "A seller withdraws the **available** balance of one currency to a saved account: bank accounts receive the campus currency (NGN/CAD), XRP addresses receive XRP. Admins send the money and mark the payout paid.", [
  e("GET", "/payouts/accounts", { auth: USR, summary: "My payout accounts", desc: "Account numbers are masked." }),
  e("POST", "/payouts/accounts", { auth: USR + " with approved KYC", summary: "Add a payout account", desc: "Max 5 accounts. The first account in each currency becomes the default. Bank account numbers are encrypted at rest.\n\nSend one of the two shapes below.",
    body: [["type","string",Y,"`bank` | `xrp`"],["bankName","string",N,"bank only, required. 2 to 120."],["bankCode","string",N,"bank only. Max 20."],["accountNumber","string",N,"bank only, required. 6 to 20 digits."],["accountName","string",N,"bank only, required. 2 to 150."],["address","string",N,"xrp only, required. Classic `r...` address."],["destinationTag","integer",N,"xrp only. 0 to 4294967295."]],
    samples: [["Bank account","POST /payouts/accounts#bank"],["XRP address","POST /payouts/accounts#xrp"]],
    errors: ["403 KYC_REQUIRED","400 TOO_MANY_ACCOUNTS","400 VALIDATION_ERROR"] }),
  e("POST", "/payouts/accounts/:id/default", { auth: USR, summary: "Make default", desc: "Default is per currency." }),
  e("DELETE", "/payouts/accounts/:id", { auth: USR, summary: "Delete an account", desc: "", errors: ["409 ACCOUNT_IN_USE (it has payout history)"] }),
  e("POST", "/payouts", { auth: USR + " with approved KYC", summary: "Withdraw available balance", desc: "Withdraws everything available in the account's currency in one payout. The funds move out of `available` immediately and the payout starts as `requested`.",
    body: [["payoutAccountId","integer",Y,"One of your payout accounts."]], errors: ["400 NOTHING_TO_WITHDRAW","403 KYC_REQUIRED","404 NOT_FOUND"] }),
  e("GET", "/payouts", { auth: USR, summary: "My payout history", desc: "`status`: `requested` | `processing` | `paid` | `failed` (failed funds return to available).", query: [["page","integer",N,""],["limit","integer",N,""]] }),
]);

mod("Messaging", "Threads are per **buyer + seller + product**. Real-time delivery is not implemented: poll `GET /conversations/unread-count` and the open thread.", [
  e("POST", "/conversations", { auth: USR, summary: "Start (or reopen) a conversation", desc: "Buyers can message the seller of any product they are allowed to see. A seller can start a conversation only with a buyer who has ordered from them, and must pass `buyerId`. Returns the existing thread if there is one.",
    body: [["productId","integer",Y,""],["buyerId","integer",N,"Only when you are the seller."],["message","string",N,"Optional first message, 1 to 2000."]], errors: ["404 NOT_FOUND","403 NO_ORDER_RELATION","400 BUYER_REQUIRED"] }),
  e("GET", "/conversations", { auth: USR, summary: "My conversations", desc: "Latest activity first, with the other person, product, last message and unread count.", query: [["page","integer",N,""],["limit","integer",N,""]] }),
  e("GET", "/conversations/unread-count", { auth: USR, summary: "Total unread messages", desc: "For a badge." }),
  e("GET", "/conversations/:id/messages", { auth: USR + " (participant)", summary: "Messages in a thread", desc: "Oldest first. Opening a thread marks the other person's messages as read. Page backwards by passing the smallest message `id` you have as `before`.", query: [["before","integer",N,"Return messages with id lower than this."],["limit","integer",N,"Default 30, max 100."]] }),
  e("POST", "/conversations/:id/messages", { auth: USR + " (participant)", summary: "Send a message", desc: "Rate limited to 30 per minute.", body: [["body","string",Y,"1 to 2000 characters, trimmed."]] }),
]);

mod("Notifications and reports", "", [
  e("GET", "/notifications", { auth: USR, summary: "My notifications", desc: "`type` examples: `new_order`, `payment_received`, `order_shipped`, `order_delivered`, `receipt_confirmed`, `payout_available`, `refund_requested`, `refund_approved`, `refund_rejected`, `payout_paid`, `payout_failed`, `kyc_approved`, `kyc_rejected`, `account_flagged`. `data` holds ids to deep-link (for example `sellerOrderId`).", query: [["page","integer",N,""],["limit","integer",N,""],["unread","string",N,"`true` = unread only."]] }),
  e("POST", "/notifications/read", { auth: USR, summary: "Mark as read", desc: "Omit `ids` (or send `{}`) to mark everything read.", body: [["ids","integer[]",N,"Up to 100 notification ids."]] }),
  e("POST", "/reports", { auth: USR, summary: "Report a product, user or message", desc: "", body: [["targetType","string",Y,"`product` | `user` | `message`"],["targetId","integer",Y,""],["reason","string",Y,"3 to 100."],["details","string",N,"Max 1000."]] }),
]);

mod("Webhooks", "", [
  e("POST", "/webhooks/paystack", { auth: "Paystack signature (`x-paystack-signature`, HMAC SHA-512 of the raw body)", summary: "Paystack event receiver", desc: "Configure this URL in the Paystack dashboard. On `charge.success` the server re-verifies the transaction with Paystack (it does not trust the webhook body), then finalises the order. Idempotent: replays are harmless. Unknown references are acknowledged and ignored.",
    response: "`200 OK` with an empty body.\n\nInvalid signature -> `401 { \"success\": false, \"error\": { \"code\": \"INVALID_SIGNATURE\", ... } }`", errors: ["401 INVALID_SIGNATURE"] }),
]);

mod("Admin", "All admin routes require a user with `role: \"admin\"` (create one with `npm run create-admin`). Non-admins get `403 FORBIDDEN`.", [
  e("GET", "/admin/kyc", { auth: ADM, summary: "KYC review queue", desc: "Oldest first.", query: [["status","string",N,"`pending` (default) | `approved` | `rejected`"],["page","integer",N,""],["limit","integer",N,""]] }),
  e("GET", "/admin/kyc/:id", { auth: ADM, summary: "KYC submission detail", desc: "Returns the decrypted ID number. Every view is written to the audit log." }),
  e("GET", "/admin/kyc/:id/file/:which", { auth: ADM, summary: "View the uploaded ID image", desc: "`:which` is `id` or `selfie`. Streams the file (image or PDF) with `Cache-Control: private, no-store`. Fetch it with the admin's Bearer token and show it as a blob; it cannot be put directly in an `<img src>` because the token travels in a header.", response: "The file bytes (`image/*` or `application/pdf`)." }),
  e("POST", "/admin/kyc/:id/approve", { auth: ADM, summary: "Approve KYC", desc: "Sets the user's `kyc_status` to `approved` and notifies them.", errors: ["409 KYC_ALREADY_REVIEWED"] }),
  e("POST", "/admin/kyc/:id/reject", { auth: ADM, summary: "Reject KYC", desc: "The user can resubmit.", body: [["reason","string",Y,"3 to 500. Shown to the user."]], errors: ["409 KYC_ALREADY_REVIEWED"] }),

  e("POST", "/admin/categories", { auth: ADM, summary: "Create a category", desc: "", body: [["name","string",Y,"2 to 100. The slug is generated."],["parentId","integer | null",N,"Makes it a sub-category."],["icon","string",N,""],["position","integer",N,"Sort order."]], errors: ["409 CONFLICT"] }),
  e("PATCH", "/admin/categories/:id", { auth: ADM, summary: "Edit a category", desc: "", body: [["name","string",N,""],["parentId","integer | null",N,""],["icon","string",N,""],["position","integer",N,""]] }),
  e("POST", "/admin/universities", { auth: ADM, summary: "Add a university to the bank", desc: "Currency comes from the country.", body: [["countryCode","string",Y,"2 letters, e.g. `NG`, `CA`. Must exist in `countries`."],["name","string",Y,"3 to 200."],["shortName","string",N,"Max 30."],["city","string",N,"Max 100."]], errors: ["400 INVALID_COUNTRY","409 CONFLICT"] }),
  e("PATCH", "/admin/universities/:id", { auth: ADM, summary: "Activate / deactivate a university", desc: "Inactive universities disappear from registration (existing users are unaffected).", body: [["active","boolean",Y,""]] }),
  e("POST", "/admin/pickup-points", { auth: ADM, summary: "Add a campus pickup point", desc: "", body: [["universityId","integer",Y,""],["name","string",Y,"2 to 150."],["description","string",N,"Max 300."]] }),
  e("PATCH", "/admin/products/:id", { auth: ADM, summary: "Moderate a product", desc: "", body: [["status","string",Y,"`active` | `removed`"]] }),

  e("GET", "/admin/payment-issues", { auth: ADM, summary: "Payments that need manual attention", desc: "Newest first. `payment.problem`: money arrived but does not match the order (for example underpaid); `payment.late`: a payment arrived after the order had already expired. Refund or reconcile these by hand. `entity_id` is the order id and `meta.reason` explains the mismatch.", query: [["page","integer",N,""],["limit","integer",N,""]] }),
  e("GET", "/admin/refunds", { auth: ADM, summary: "Refund requests", desc: "Oldest first.", query: [["status","string",N,"`open` (default) | `approved` | `rejected` | `cancelled`"],["page","integer",N,""],["limit","integer",N,""]] }),
  e("POST", "/admin/refunds/:id/approve", { auth: ADM, summary: "Approve a refund", desc: "The seller's held money and the platform fee are reversed, and the buyer is owed what they paid for that seller's part. **Naira** payments are refunded automatically through Paystack (`autoRefunded: true`). **XRP** refunds are not sent automatically: send the XRP yourself, then call `mark-paid`.", body: [["note","string",N,"Max 500."]], errors: ["409 ALREADY_RESOLVED"] }),
  e("POST", "/admin/refunds/:id/reject", { auth: ADM, summary: "Reject a refund", desc: "The seller order returns to its previous status and, if it was delivered, is released to the seller on the next job run (within a minute).", body: [["note","string",N,"Max 500. Shown to the buyer."]], errors: ["409 ALREADY_RESOLVED"] }),
  e("POST", "/admin/refunds/:id/mark-paid", { auth: ADM, summary: "Record a manual refund as sent", desc: "For approved refunds still pending (XRP).", body: [["txHash","string",N,"Max 100. Saved in the audit log."]], errors: ["409 INVALID_STATE"] }),
  e("GET", "/admin/payouts", { auth: ADM, summary: "Payout queue", desc: "Includes the destination (decrypted bank account number or XRP address and tag) so it can be paid.", query: [["status","string",N,"`requested` (default) | `processing` | `paid` | `failed`"],["page","integer",N,""],["limit","integer",N,""]] }),
  e("POST", "/admin/payouts/:id/processing", { auth: ADM, summary: "Mark payout as processing", desc: "", errors: ["409 INVALID_STATE"] }),
  e("POST", "/admin/payouts/:id/paid", { auth: ADM, summary: "Mark payout as paid", desc: "Notifies the seller.", body: [["providerRef","string",N,"Bank / provider reference."],["xrpTxHash","string",N,"For XRP payouts."]], errors: ["409 INVALID_STATE"] }),
  e("POST", "/admin/payouts/:id/fail", { auth: ADM, summary: "Mark payout as failed", desc: "The funds return to the seller's `available` balance and they are notified.", body: [["reason","string",Y,"3 to 300. Shown to the seller."]], errors: ["409 INVALID_STATE"] }),

  e("GET", "/admin/reports", { auth: ADM, summary: "User reports", desc: "", query: [["status","string",N,"`open` (default) | `reviewed` | `dismissed`"],["page","integer",N,""],["limit","integer",N,""]] }),
  e("PATCH", "/admin/reports/:id", { auth: ADM, summary: "Update a report", desc: "", body: [["status","string",Y,"`reviewed` | `dismissed`"]] }),
  e("GET", "/admin/flags", { auth: ADM, summary: "Flagged users", desc: "Buyers who did not confirm receipt in time (and other flags). Unresolved only unless `all=true`.", query: [["all","string",N,"`true` to include resolved."],["page","integer",N,""],["limit","integer",N,""]] }),
  e("POST", "/admin/flags/:id/resolve", { auth: ADM, summary: "Resolve a flag", desc: "" }),
  e("GET", "/admin/users", { auth: ADM, summary: "Search users", desc: "", query: [["q","string",N,"Matches email or display name."],["page","integer",N,""],["limit","integer",N,""]] }),
  e("PATCH", "/admin/users/:id/status", { auth: ADM, summary: "Suspend / reactivate a user", desc: "Suspending also revokes all of the user's sessions. You cannot change your own status.", body: [["status","string",Y,"`active` | `suspended`"]] }),
]);

mod("Testing helpers (mock mode only)", "These routes exist **only** when `PAYMENTS_MOCK=true` (refused in production). They simulate the buyer paying or signing so you can build the checkout UI without Paystack or Xaman.", [
  e("POST", "/dev/mock-pay/:reference", { auth: PUB, summary: "Pretend the buyer paid on Paystack", desc: "`:reference` is `payment.reference` from checkout. Then call `GET /orders/:id/payment`. Optional query `paidMinor` (kobo) simulates Paystack charging a different amount, e.g. the order total plus fees, or less than the total." }),
  e("POST", "/dev/mock-sign/:uuid", { auth: PUB, summary: "Pretend the buyer signed in Xaman", desc: "`:uuid` is `payment.xaman.payloadUuid` (or a wallet-connect `payloadUuid`)." }),
]);
