// End-to-end test against a running server with PAYMENTS_MOCK=true.
// Usage: see tests/README or the run command in the project README.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { generateOpaqueToken } from '../src/utils/tokens.js';
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { releaseDue } from '../src/services/releaseService.js';
import { expireStale } from '../src/services/paymentService.js';

const B = process.env.API_URL ?? 'http://localhost:4000/api/v1';
let pass = 0; let fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass += 1; console.log(`  ok    ${name}`); } else { fail += 1; console.log(`  FAIL  ${name}${extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''}`); }
};
const section = (t) => console.log(`\n== ${t}`);

const samples = { endpoints: {}, errors: {} };
const normPath = (method, path) => `${method} ${path.split('?')[0]
  .replace(/\/(\d+)(?=\/|$)/g, '/:id').replace(/\/[0-9a-f]{8}-[0-9a-f-]{27}(?=\/|$)/g, '/:id')
  .replace(/\/(mock-pay|mock-sign)\/[^/]+/, '/$1/:id')}`;

const variant = (method, path, body, json) => {
  if (path === '/orders/checkout') return `#${body.paymentMethod}`;
  if (method === 'POST' && path === '/payouts/accounts') return `#${body.type}`;
  if (/^\/orders\/\d+\/payment$/.test(path)) return `#${json.data.status}`;
  return '';
};

async function api(method, path, { token, body, form, cookie } = {}) {
  const headers = {}; let payload;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(B + path, { method, headers, body: payload });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  if (process.env.RECORD && json && typeof json === 'object') {
    if (json.success === false && json.error?.code) samples.errors[json.error.code] ??= { status: res.status, ...json.error };
    else if (res.status < 400 && json.success) samples.endpoints[normPath(method, path) + variant(method, path, body, json)] ??= { status: res.status, request: form ? '[multipart]' : body, response: json };
  }
  return { status: res.status, json, data: json?.data, err: json?.error, res };
}
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 1)]);
const imgForm = (field, n = 1) => { const f = new FormData(); for (let i = 0; i < n; i++) f.append(field, new Blob([PNG], { type: 'image/png' }), `p${i}.png`); return f; };
const q = async (sql, params = []) => (await pool.query(sql, params))[0];

async function register(email, universityId, name) {
  const r = await api('POST', '/auth/register', { body: { email, password: 'Passw0rdX', firstName: name, lastName: 'Test', universityId } });
  await q('UPDATE users SET email_verified_at = NOW() WHERE id = ?', [r.data.user.id]);
  return { id: r.data.user.id, token: r.data.accessToken, email };
}
const login = async (email) => (await api('POST', '/auth/login', { body: { email, password: 'Passw0rdX' } })).data?.accessToken;

// ----------------------------------------------------------------------------
section('Setup: users, catalog');
const unis = (await api('GET', '/universities')).data.universities;
const uniben = unis.find((u) => u.short_name === 'UNIBEN'); const uoft = unis.find((u) => u.short_name === 'UofT');
check('universities carry country + currency', uniben.currency === 'NGN' && uoft.currency === 'CAD' && uoft.country_code === 'CA');
const cats = (await api('GET', '/categories')).data.categories;
const electronics = cats.find((c) => c.name === 'Electronics');
check('category tree has children', electronics.children.length === 2);

const S = await register('seller@t.com', uniben.id, 'Seller');
const S2 = await register('seller2@t.com', uniben.id, 'Seller2');
const BY = await register('buyer@t.com', uniben.id, 'Buyer');
const BY2 = await register('buyer2@t.com', uniben.id, 'Buyer2');
const OUT = await register('outsider@t.com', uoft.id, 'Outsider');
const admin = { token: await login('admin@t.com') };
check('admin can log in', Boolean(admin.token));
const me = (await api('GET', '/users/me', { token: OUT.token })).data.user;
check('country/currency attached from university (CA/CAD)', me.country_code === 'CA' && me.currency === 'CAD');

// ----------------------------------------------------------------------------
section('Profile');
let r = await api('PATCH', '/users/me', { token: S.token, body: { bio: 'I sell things', campusLocation: 'Hostel B', phone: '+234 801 111 2222' } });
check('profile update', r.status === 200 && r.data.user.bio === 'I sell things' && r.data.user.phone === '+2348011112222', r.err);
r = await api('POST', '/users/me/avatar', { token: S.token, form: imgForm('avatar') });
check('avatar upload returns public url', r.status === 200 && r.data.user.avatar_url?.includes('/uploads/avatars/'), r.err);
const avatarRes = await fetch(r.data.user.avatar_url);
check('avatar is served statically', avatarRes.status === 200 && avatarRes.headers.get('content-type') === 'image/png');
const fakeForm = new FormData(); fakeForm.append('avatar', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'x.png');
r = await api('POST', '/users/me/avatar', { token: S.token, form: fakeForm });
check('fake image (wrong magic bytes) rejected', r.status === 400 && r.err.code === 'UNSUPPORTED_FILE', r.err);

// ----------------------------------------------------------------------------
section('KYC gate on selling');
const prodBody = { title: 'iPhone 12 128GB', description: 'Clean', price: 2500.5, categoryId: electronics.children[0].id, condition: 'used', stock: 5 };
r = await api('POST', '/products', { token: S.token, body: prodBody });
check('cannot list before KYC', r.status === 403 && r.err.code === 'KYC_REQUIRED', r.err);

for (const u of [S, S2]) {
  const f = new FormData(); f.append('idType', 'national_id'); f.append('idNumber', 'NIN-12345678901'); f.append('idFile', new Blob([PNG], { type: 'image/png' }), 'id.png');
  r = await api('POST', '/kyc', { token: u.token, form: f });
  check(`KYC submit (${u.email})`, r.status === 201 && r.data.status === 'pending', r.err);
}
r = await api('POST', '/kyc', { token: S.token, form: (() => { const f = new FormData(); f.append('idType', 'passport'); f.append('idNumber', 'X1234567'); f.append('idFile', new Blob([PNG]), 'a.png'); return f; })() });
check('double submit blocked while pending', r.status === 409, r.err);
r = await api('GET', '/admin/kyc', { token: S.token });
check('non-admin cannot see KYC queue', r.status === 403);
r = await api('GET', '/admin/kyc?status=pending', { token: admin.token });
check('admin sees pending KYC', r.data.submissions.length === 2);
const kycId = r.data.submissions.find((s) => s.email === 'seller@t.com').id;
r = await api('GET', `/admin/kyc/${kycId}`, { token: admin.token });
check('admin sees decrypted ID number', r.data.submission.idNumber === 'NIN-12345678901', r.data);
const idRow = (await q('SELECT id_number_enc FROM kyc_submissions WHERE id = ?', [kycId]))[0];
check('ID number is encrypted at rest', !idRow.id_number_enc.toString('utf8').includes('NIN-1234'));
r = await api('GET', `/admin/kyc/${kycId}/file/id`, { token: admin.token });
check('admin can fetch private ID file', r.status === 200);
check('private files are NOT served publicly', (await fetch(`${B.replace('/api/v1', '')}/uploads/kyc/anything.png`)).status === 404);
const kycs = (await api('GET', '/admin/kyc?status=pending', { token: admin.token })).data.submissions;
r = await api('POST', `/admin/kyc/${kycs[0].id}/approve`, { token: admin.token });
check('approve #1', r.status === 200, r.err);
r = await api('POST', `/admin/kyc/${kycs[0].id}/approve`, { token: admin.token });
check('re-approve blocked', r.status === 409);
// reject then re-approve flow for the other one
r = await api('POST', `/admin/kyc/${kycs[1].id}/reject`, { token: admin.token, body: { reason: 'Blurry photo' } });
check('reject #2', r.status === 200);
const rejectedUser = kycs[1].email === 'seller@t.com' ? S : S2;
check('rejected user kyc_status=rejected', (await api('GET', '/kyc/status', { token: rejectedUser.token })).data.kycStatus === 'rejected');
{
  const f = new FormData(); f.append('idType', 'national_id'); f.append('idNumber', 'NIN-99999999'); f.append('idFile', new Blob([PNG]), 'id.png');
  r = await api('POST', '/kyc', { token: rejectedUser.token, form: f });
  check('can resubmit after rejection', r.status === 201, r.err);
  const k2 = (await api('GET', '/admin/kyc?status=pending', { token: admin.token })).data.submissions[0];
  await api('POST', `/admin/kyc/${k2.id}/approve`, { token: admin.token });
}
check('both sellers approved', (await q("SELECT COUNT(*) n FROM users WHERE kyc_status='approved' AND email IN ('seller@t.com','seller2@t.com')"))[0].n === 2);
S.token = await login(S.email); S2.token = await login(S2.email);

// ----------------------------------------------------------------------------
section('Products + university-scoped feed');
r = await api('POST', '/products', { token: S.token, body: prodBody });
check('KYC-approved seller can create (draft)', r.status === 201 && r.data.product.status === 'draft', r.err);
const p1 = r.data.product;
check('product inherits seller university + currency', p1.university_id === uniben.id && p1.currency === 'NGN' && p1.price_minor === 250050);
r = await api('PATCH', `/products/${p1.id}`, { token: S.token, body: { status: 'active' } });
check('cannot publish without image', r.status === 400 && r.err.code === 'IMAGE_REQUIRED', r.err);
r = await api('POST', `/products/${p1.id}/images`, { token: S.token, form: imgForm('images', 2) });
check('upload 2 images', r.status === 201 && r.data.product.images.length === 2, r.err);
r = await api('PATCH', `/products/${p1.id}`, { token: S.token, body: { status: 'active' } });
check('publish', r.status === 200 && r.data.product.status === 'active', r.err);
r = await api('PATCH', `/products/${p1.id}`, { token: BY.token, body: { title: 'hijack' } });
check("others cannot edit someone's product", r.status === 404);
r = await api('POST', '/products', { token: S.token, body: { ...prodBody, price: 10.123 } });
check('price with 3 decimals rejected', r.status === 400);

const mk = async (owner, body, publish = true) => {
  const c = (await api('POST', '/products', { token: owner.token, body })).data.product;
  await api('POST', `/products/${c.id}/images`, { token: owner.token, form: imgForm('images') });
  if (publish) await api('PATCH', `/products/${c.id}`, { token: owner.token, body: { status: 'active' } });
  return c;
};
const p2 = await mk(S2, { title: 'Calculus Textbook', price: 1000, categoryId: cats.find((c) => c.name === 'Books & Study').children[0].id, stock: 5 });
const p3 = await mk(S, { title: 'Last Unit Lamp', price: 500, categoryId: cats.find((c) => c.name === 'Home & Hostel').id, stock: 1 });

const guest = await api('GET', '/products?limit=50');
check('guest sees all universities', guest.data.scope === 'all_universities' && guest.data.page.total === 3, guest.data.page);
const asBuyer = await api('GET', '/products?limit=50', { token: BY.token });
check('logged-in sees own university only', asBuyer.data.scope === 'my_university' && asBuyer.data.page.total === 3);
const asOutsider = await api('GET', '/products?limit=50', { token: OUT.token });
check('other-university user sees none of them', asOutsider.data.products.length === 0, asOutsider.data.page);
check('guest can still open product detail', (await api('GET', `/products/${p1.id}`)).status === 200);
check('other-university user gets 404 on detail', (await api('GET', `/products/${p1.id}`, { token: OUT.token })).status === 404);
check('draft hidden from public', (await api('GET', `/products/${(await api('POST', '/products', { token: S.token, body: prodBody })).data.product.id}`)).status === 404);
r = await api('GET', `/products?q=textbook`, { token: BY.token });
check('search by text', r.data.products.length === 1 && r.data.products[0].id === p2.id);
r = await api('GET', `/products?category=${electronics.id}`, { token: BY.token });
check('category filter includes sub-categories', r.data.products.length === 1 && r.data.products[0].id === p1.id);
r = await api('GET', '/products?sort=price_asc&minPrice=600', { token: BY.token });
check('price filter + sort', r.data.products.length === 2 && r.data.products[0].price_minor === 100000, r.data.products.map((p) => p.price_minor));
r = await api('GET', '/products/mine', { token: S.token });
check("seller's own listing includes drafts", r.data.products.length >= 3);

// ----------------------------------------------------------------------------
section('Cart + wishlist');
r = await api('POST', '/cart/items', { token: S.token, body: { productId: p1.id, quantity: 1 } });
check('cannot add own product', r.status === 400 && r.err.code === 'OWN_PRODUCT');
r = await api('POST', '/cart/items', { token: OUT.token, body: { productId: p1.id, quantity: 1 } });
check('cannot add other-university product', r.status === 404);
r = await api('POST', '/cart/items', { token: BY.token, body: { productId: p1.id, quantity: 99 } });
check('cannot exceed stock', r.status === 400 && r.err.code === 'INSUFFICIENT_STOCK');
await api('POST', '/cart/items', { token: BY.token, body: { productId: p1.id, quantity: 2 } });
r = await api('POST', '/cart/items', { token: BY.token, body: { productId: p2.id, quantity: 1 } });
check('multi-seller cart grouped by seller', r.data.cart.sellers.length === 2 && r.data.cart.subtotalMinor === 600100 && r.data.cart.itemCount === 3, r.data.cart);
r = await api('PATCH', `/cart/items/${p1.id}`, { token: BY.token, body: { quantity: 2 } });
check('update quantity', r.status === 200);
r = await api('POST', `/wishlist/${p3.id}`, { token: BY.token });
check('wishlist add', r.status === 201 && r.data.items.length === 1);
check('wishlist respects university scope', (await api('POST', `/wishlist/${p3.id}`, { token: OUT.token })).status === 404);

// ----------------------------------------------------------------------------
section('Concurrency: two buyers, one last unit');
await api('POST', '/cart/items', { token: BY.token, body: { productId: p3.id, quantity: 1 } });
await api('POST', '/cart/items', { token: BY2.token, body: { productId: p3.id, quantity: 1 } });
await api('DELETE', `/cart/items/${p3.id}`, { token: BY.token }); // BY keeps its real cart for the next section
const bc = await api('POST', '/cart/items', { token: BY.token, body: { productId: p3.id, quantity: 1 } });
// BY and BY2 both hold p3; race them
const [r1, r2] = await Promise.all([
  api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'fiat' } }),
  api('POST', '/orders/checkout', { token: BY2.token, body: { paymentMethod: 'fiat' } }),
]);
const codes = [r1.status, r2.status].sort();
check('exactly one buyer wins the last unit', codes[0] === 201 && codes[1] === 409, [r1.status, r1.err?.code, r2.status, r2.err?.code]);
check('stock is 0 / sold_out after the win', (await q('SELECT stock, status FROM products WHERE id = ?', [p3.id]))[0].status === 'sold_out');
// cancel the pending orders to put everything back
for (const [res, who] of [[r1, BY], [r2, BY2]]) if (res.status === 201) await api('POST', `/orders/${res.data.order.id}/cancel`, { token: who.token });
check('cancelling restores the unit', (await q('SELECT stock, status FROM products WHERE id = ?', [p3.id]))[0].stock === 1);
await api('DELETE', `/cart/items/${p3.id}`, { token: BY.token }); await api('DELETE', '/cart', { token: BY2.token });

// ----------------------------------------------------------------------------
section('Order A: naira checkout (2 sellers)');
r = await api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'xrp' } });
check('(sanity) xrp checkout works for NGN campus too', r.status === 201, r.err);
const xrpProbe = r.data;
await api('POST', `/orders/${xrpProbe.order.id}/cancel`, { token: BY.token });
r = await api('POST', '/orders/checkout', { token: BY2.token, body: { paymentMethod: 'fiat' } });
check('empty cart cannot check out', r.status === 400 && r.err.code === 'CART_EMPTY', r.err);
r = await api('POST', '/orders/checkout', { token: OUT.token, body: { paymentMethod: 'fiat' } });
check('CAD campus: card checkout not available yet, XRP is', r.status === 400 && r.err.code === 'PAYMENT_METHOD_UNAVAILABLE', r.err);

r = await api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'fiat' } });
check('checkout creates order + Paystack link', r.status === 201 && r.data.payment.authorizationUrl && r.data.order.total_paid_minor === 600100, r.err ?? r.data);
const orderA = r.data.order; const payA = r.data.payment;
check('stock reserved (p1 5 -> 3)', (await q('SELECT stock FROM products WHERE id = ?', [p1.id]))[0].stock === 3);
check('fee fields hidden from buyer', orderA.sellerOrders.every((s) => s.fee_minor === undefined));
r = await api('GET', `/orders/${orderA.id}/payment`, { token: BY.token });
check('unpaid order stays pending_payment', r.data.status === 'pending_payment');
check("seller can't see unpaid orders", (await api('GET', '/seller/orders', { token: S.token })).data.orders.length === 0);
await api('POST', `/dev/mock-pay/${payA.reference}`);
r = await api('GET', `/orders/${orderA.id}/payment`, { token: BY.token });
check('after payment, order is paid', r.data.status === 'paid', r.data);
r = await api('GET', `/orders/${orderA.id}/payment`, { token: BY.token });
check('verify is idempotent', r.data.status === 'paid' && (await q("SELECT COUNT(*) n FROM ledger_entries WHERE kind='escrow_hold'"))[0].n === 2);
check('cart cleared after payment', (await api('GET', '/cart', { token: BY.token })).data.cart.itemCount === 0);
r = await api('GET', '/seller/summary', { token: S.token });
check('seller pending payout NGN = 95% of 5,001.00', r.data.pendingPayout.NGN === 475095 && r.data.pendingSales.count === 1, r.data);
r = await api('GET', '/seller/summary', { token: S2.token });
check('seller2 pending payout NGN = 95% of 1,000.00', r.data.pendingPayout.NGN === 95000);
check('platform fee rows = 5%', Number((await q("SELECT SUM(amount_minor) s FROM ledger_entries WHERE kind='platform_fee'"))[0].s) === 30005);

const so1 = (await q('SELECT id FROM seller_orders WHERE seller_id = ?', [S.id]))[0].id;
const so2 = (await q('SELECT id FROM seller_orders WHERE seller_id = ?', [S2.id]))[0].id;
r = await api('POST', `/seller/orders/${so1}/deliver`, { token: S2.token });
check("seller can't act on another seller's order", r.status === 404);
r = await api('POST', `/orders/seller-orders/${so1}/confirm`, { token: BY.token });
check('buyer cannot confirm before delivery', r.status === 409);
r = await api('POST', `/seller/orders/${so1}/ship`, { token: S.token });
check('ship', r.data.sellerOrder.status === 'shipped');
r = await api('POST', `/seller/orders/${so1}/deliver`, { token: S.token });
check('deliver sets 7-day auto release', r.data.sellerOrder.status === 'delivered' && r.data.sellerOrder.release_at, r.err);
let row = (await q('SELECT TIMESTAMPDIFF(HOUR, NOW(), release_at) h FROM seller_orders WHERE id = ?', [so1]))[0];
check('auto-release is ~7 days out', row.h >= 166 && row.h <= 168, row);
r = await api('POST', `/orders/seller-orders/${so1}/confirm`, { token: BY.token });
check('buyer confirms receipt', r.status === 200 && r.data.sellerOrder.buyer_confirmed_at, r.err);
row = (await q('SELECT TIMESTAMPDIFF(HOUR, NOW(), release_at) h FROM seller_orders WHERE id = ?', [so1]))[0];
check('confirm shortens payout to the 3-day refund window', row.h >= 70 && row.h <= 72, row);
r = await api('POST', `/orders/seller-orders/${so1}/confirm`, { token: BY.token });
check('cannot confirm twice', r.status === 409);

// ----------------------------------------------------------------------------
section('Refund: rejected -> seller paid');
r = await api('POST', `/orders/seller-orders/${so1}/refund`, { token: BY.token, body: { reason: 'damaged', details: 'screen cracked' } });
check('buyer requests refund inside window', r.status === 201, r.err);
const rf1 = r.data.refund.id;
check('order frozen as refund_requested', (await q('SELECT status FROM seller_orders WHERE id = ?', [so1]))[0].status === 'refund_requested');
await q('UPDATE seller_orders SET release_at = NOW() - INTERVAL 1 HOUR WHERE id = ?', [so1]);
await releaseDue();
check('release job does NOT pay while a refund is open', (await q('SELECT status FROM seller_orders WHERE id = ?', [so1]))[0].status === 'refund_requested');
check('non-admin cannot resolve refunds', (await api('POST', `/admin/refunds/${rf1}/approve`, { token: S.token, body: {} })).status === 403);
r = await api('GET', '/admin/refunds', { token: admin.token });
check('admin sees open refund', r.data.refunds.length === 1);
r = await api('POST', `/admin/refunds/${rf1}/reject`, { token: admin.token, body: { note: 'Item was fine' } });
check('admin rejects', r.status === 200, r.err);
await releaseDue();
row = (await q('SELECT status FROM seller_orders WHERE id = ?', [so1]))[0];
check('after rejection the release job completes the order', row.status === 'completed', row);
r = await api('GET', '/seller/summary', { token: S.token });
check('seller funds now AVAILABLE (475,095 kobo)', r.data.availableToWithdraw.NGN === 475095 && (r.data.pendingPayout.NGN ?? 0) === 0, r.data.balances);

// ----------------------------------------------------------------------------
section('Refund: approved -> buyer refunded');
await api('POST', `/seller/orders/${so2}/deliver`, { token: S2.token });
r = await api('POST', `/orders/seller-orders/${so2}/refund`, { token: BY.token, body: { reason: 'not_as_described' } });
const rf2 = r.data.refund.id;
r = await api('POST', `/admin/refunds/${rf2}/approve`, { token: admin.token, body: {} });
check('approve triggers automatic Paystack refund', r.status === 200 && r.data.autoRefunded === true, r.err ?? r.data);
const led = await q('SELECT kind, status, amount_minor FROM ledger_entries WHERE seller_order_id = ? ORDER BY id', [so2]);
check('seller money reversed, buyer refund recorded + paid', led.find((l) => l.kind === 'escrow_hold').status === 'reversed' && led.find((l) => l.kind === 'refund').status === 'paid_out' && Number(led.find((l) => l.kind === 'refund').amount_minor) === 100000, led);
check('refunded seller has nothing pending', ((await api('GET', '/seller/summary', { token: S2.token })).data.pendingPayout.NGN ?? 0) === 0);
check('cannot refund after resolution', (await api('POST', `/orders/seller-orders/${so2}/refund`, { token: BY.token, body: { reason: 'other' } })).status === 409);

// ----------------------------------------------------------------------------
section('Order B: XRP via Xaman');
await api('POST', '/cart/items', { token: BY.token, body: { productId: p2.id, quantity: 1 } });
r = await api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'xrp' } });
check('XRP checkout returns Xaman payload', r.status === 201 && r.data.payment.xaman.payloadUuid, r.err);
const orderB = r.data.order; const payB = r.data.payment;
check('1,000 NGN at 1,000 NGN/XRP = 1 XRP = 1,000,000 drops; tag = order id', payB.amountDrops === 1000000 && payB.destinationTag === orderB.id, payB);
check('order stored in XRP', orderB.payment_currency === 'XRP' && orderB.total_paid_minor === 1000000);
r = await api('GET', `/orders/${orderB.id}/payment`, { token: BY.token });
check('unsigned payload = still pending', r.data.status === 'pending_payment');
await api('POST', `/dev/mock-sign/${payB.xaman.payloadUuid}`);
r = await api('GET', `/orders/${orderB.id}/payment`, { token: BY.token });
check('signed + ledger-verified = paid', r.data.status === 'paid', r.data);
r = await api('GET', '/seller/summary', { token: S2.token });
check('XRP sale shows under pending XRP (950,000 drops = 1 XRP - 5%)', r.data.pendingPayout.XRP === 950000, r.data.balances);
check('buyer wallet recorded from the payment', (await api('GET', '/wallets', { token: BY.token })).data.wallets.length === 1);
check('tx hash stored', Boolean((await q('SELECT xrp_tx_hash FROM payments WHERE order_id = ?', [orderB.id]))[0].xrp_tx_hash));
r = await api('POST', '/wallets/xaman/connect', { token: BY2.token });
check('wallet connect payload created', r.status === 201 && r.data.payloadUuid);
await api('POST', `/dev/mock-sign/${r.data.payloadUuid}`);
r = await api('GET', `/wallets/xaman/connect/${r.data.payloadUuid}`, { token: BY2.token });
check('wallet connected', r.data.status === 'connected' && r.data.wallets.length === 1);
r = await api('GET', `/wallets/xaman/connect/${(await api('POST', '/wallets/xaman/connect', { token: BY.token })).data.payloadUuid}`, { token: BY2.token });
check("cannot resolve someone else's connect request", r.status === 404);

section('Auto-release after 7 days + buyer flag');
const so3 = (await q('SELECT id FROM seller_orders WHERE order_id = ?', [orderB.id]))[0].id;
await api('POST', `/seller/orders/${so3}/deliver`, { token: S2.token });
await q('UPDATE seller_orders SET release_at = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [so3]);
await releaseDue();
row = (await q('SELECT status, auto_completed FROM seller_orders WHERE id = ?', [so3]))[0];
check('seller auto-paid when buyer never confirms', row.status === 'completed' && row.auto_completed === 1, row);
const flags = await q('SELECT reason FROM user_flags WHERE user_id = ?', [BY.id]);
check('buyer account flagged', flags.length === 1 && flags[0].reason === 'no_receipt_confirmation', flags);
check('flag visible to admin', (await api('GET', '/admin/flags', { token: admin.token })).data.flags.length === 1);
check('seller2 XRP now available', (await api('GET', '/seller/summary', { token: S2.token })).data.availableToWithdraw.XRP === 950000);

// ----------------------------------------------------------------------------
section('Payout accounts + payouts');
r = await api('POST', '/payouts/accounts', { token: S2.token, body: { type: 'xrp', address: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe', destinationTag: 123 } });
check('add XRP payout address', r.status === 201 && r.data.account.currency === 'XRP' && r.data.account.isDefault, r.err);
check('invalid XRP address rejected', (await api('POST', '/payouts/accounts', { token: S2.token, body: { type: 'xrp', address: 'not-an-address' } })).status === 400);
const xrpAcct = r.data.account.id;
r = await api('POST', '/payouts', { token: S2.token, body: { payoutAccountId: xrpAcct } });
check('request XRP payout of all available', r.status === 201 && Number(r.data.payout.amount_minor) === 950000, r.err ?? r.data);
const payoutX = r.data.payout.id;
check('available drops to zero', ((await api('GET', '/seller/summary', { token: S2.token })).data.availableToWithdraw.XRP ?? 0) === 0);
check('cannot double-withdraw', (await api('POST', '/payouts', { token: S2.token, body: { payoutAccountId: xrpAcct } })).err?.code === 'NOTHING_TO_WITHDRAW');
check('buyer without KYC cannot add payout account', (await api('POST', '/payouts/accounts', { token: BY.token, body: { type: 'xrp', address: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe' } })).status === 403);
r = await api('GET', '/admin/payouts?status=requested', { token: admin.token });
check('admin sees payout with destination', r.data.payouts.length === 1 && r.data.payouts[0].xrp_address === 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe');
await api('POST', `/admin/payouts/${payoutX}/processing`, { token: admin.token });
r = await api('POST', `/admin/payouts/${payoutX}/paid`, { token: admin.token, body: { xrpTxHash: 'ABC123' } });
check('admin marks XRP payout paid', r.status === 200, r.err);

r = await api('POST', '/payouts/accounts', { token: S.token, body: { type: 'bank', bankName: 'GTBank', accountNumber: '0123456789', accountName: 'Seller Test' } });
check('add bank account (NGN) with masked number', r.status === 201 && r.data.account.currency === 'NGN' && r.data.account.accountNumberMasked === '****6789', r.err);
const bankAcct = r.data.account.id;
check('account number encrypted at rest', !(await q('SELECT account_number_enc e FROM payout_accounts WHERE id = ?', [bankAcct]))[0].e.toString().includes('0123456789'));
r = await api('POST', '/payouts', { token: S.token, body: { payoutAccountId: bankAcct } });
check('NGN payout requested (475,095 kobo)', r.status === 201 && Number(r.data.payout.amount_minor) === 475095, r.err);
const payoutN = r.data.payout.id;
r = await api('POST', `/admin/payouts/${payoutN}/fail`, { token: admin.token, body: { reason: 'Account name mismatch' } });
check('failed payout returns funds to available', r.status === 200 && (await api('GET', '/seller/summary', { token: S.token })).data.availableToWithdraw.NGN === 475095);

// ----------------------------------------------------------------------------
section('Webhook + expiry');
await api('POST', '/cart/items', { token: BY.token, body: { productId: p1.id, quantity: 1 } });
r = await api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'fiat' } });
const orderC = r.data.order; const refC = r.data.payment.reference;
await api('POST', `/dev/mock-pay/${refC}`);
const evt = JSON.stringify({ event: 'charge.success', data: { reference: refC } });
const send = (sig) => fetch(`${B}/webhooks/paystack`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-paystack-signature': sig }, body: evt });
check('webhook with bad signature rejected', (await send('deadbeef')).status === 401);
check('order still unpaid after bad webhook', (await q('SELECT status FROM orders WHERE id = ?', [orderC.id]))[0].status === 'pending_payment');
const good = crypto.createHmac('sha512', env.PAYSTACK_SECRET_KEY).update(evt).digest('hex');
check('webhook with valid signature accepted', (await send(good)).status === 200);
check('webhook marked the order paid', (await q('SELECT status FROM orders WHERE id = ?', [orderC.id]))[0].status === 'paid');
check('replayed webhook is harmless', (await send(good)).status === 200 && (await q("SELECT COUNT(*) n FROM ledger_entries WHERE kind='escrow_hold' AND seller_order_id IN (SELECT id FROM seller_orders WHERE order_id = ?)", [orderC.id]))[0].n === 1);

await api('POST', '/cart/items', { token: BY.token, body: { productId: p1.id, quantity: 1 } });
const stockBefore = (await q('SELECT stock FROM products WHERE id = ?', [p1.id]))[0].stock;
r = await api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'fiat' } });
const orderD = r.data.order;
check('stock reserved by pending order', (await q('SELECT stock FROM products WHERE id = ?', [p1.id]))[0].stock === stockBefore - 1);
await q("UPDATE payments SET quote_expires_at = NOW() - INTERVAL 1 MINUTE WHERE order_id = ?", [orderD.id]);
await expireStale();
check('unpaid order expires', (await q('SELECT status FROM orders WHERE id = ?', [orderD.id]))[0].status === 'expired');
check('expiry gives the stock back', (await q('SELECT stock FROM products WHERE id = ?', [p1.id]))[0].stock === stockBefore);

// ----------------------------------------------------------------------------
section('Paystack fee pass-through + underpayment');
await api('DELETE', '/cart', { token: BY.token }); // the expired order above left its items in the cart
await api('POST', '/cart/items', { token: BY.token, body: { productId: p1.id, quantity: 1 } });
r = await api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'fiat' } });
const orderE = r.data.order; const payE = r.data.payment;
await api('POST', `/dev/mock-pay/${payE.reference}?paidMinor=${payE.amountMinor + 200000}`); // customer charged order total + NGN 2,000 fee
r = await api('GET', `/orders/${orderE.id}/payment`, { token: BY.token });
check('customer charged an extra NGN 2,000 fee still completes the order', r.data.status === 'paid' && !r.data.issue, r.data);
const rawE = (await q('SELECT raw_payload FROM payments WHERE order_id = ?', [orderE.id]))[0].raw_payload;
const rawEObj = typeof rawE === 'string' ? JSON.parse(rawE) : rawE;
check('paid / requested / fees are recorded on the payment', rawEObj?.feesMinor === 200000 && rawEObj?.requestedMinor === payE.amountMinor, rawEObj);
const soE = (await q('SELECT settle_gross_minor, fee_minor, seller_net_minor FROM seller_orders WHERE order_id = ?', [orderE.id]))[0];
check('seller is credited from the order total, not from the extra fee', Number(soE.settle_gross_minor) === payE.amountMinor && Number(soE.seller_net_minor) === payE.amountMinor - Number(soE.fee_minor), soE);

await api('POST', '/cart/items', { token: BY.token, body: { productId: p1.id, quantity: 1 } });
r = await api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'fiat' } });
const orderF = r.data.order; const payF = r.data.payment;
await api('POST', `/dev/mock-pay/${payF.reference}?paidMinor=${payF.amountMinor - 1}`); // short by 1 kobo
r = await api('GET', `/orders/${orderF.id}/payment`, { token: BY.token });
check('underpayment is NOT accepted and is flagged to the client', r.data.status === 'pending_payment' && r.data.issue === 'payment_mismatch', r.data);
check('underpaid order has no escrow entries', (await q("SELECT COUNT(*) n FROM ledger_entries WHERE seller_order_id IN (SELECT id FROM seller_orders WHERE order_id = ?)", [orderF.id]))[0].n === 0);
r = await api('GET', '/admin/payment-issues', { token: admin.token });
check('admin sees the payment issue', r.data.issues.some((i) => i.entity_id === orderF.id && i.action === 'payment.problem' && /expected/.test(i.meta?.reason ?? '')), r.data);
check('non-admin cannot see payment issues', (await api('GET', '/admin/payment-issues', { token: BY.token })).status === 403);
await q('UPDATE payments SET quote_expires_at = NOW() - INTERVAL 1 MINUTE WHERE order_id = ?', [orderF.id]);
await expireStale();
check('the unmatched order still expires cleanly (stock released), money is left for admin review', (await q('SELECT status FROM orders WHERE id = ?', [orderF.id]))[0].status === 'expired');

// ----------------------------------------------------------------------------
section('Messaging');
r = await api('POST', '/conversations', { token: OUT.token, body: { productId: p1.id, message: 'hi' } });
check('other-university user cannot message about the product', r.status === 404);
r = await api('POST', '/conversations', { token: BY.token, body: { productId: p1.id, message: 'Is it still available?' } });
check('buyer starts conversation with first message', r.status === 201, r.err);
const convo = r.data.conversation.id;
check('same buyer/seller/product reuses the thread', (await api('POST', '/conversations', { token: BY.token, body: { productId: p1.id } })).data.conversation.id === convo);
check('seller sees 1 unread', (await api('GET', '/conversations/unread-count', { token: S.token })).data.unread === 1);
r = await api('GET', `/conversations/${convo}/messages`, { token: S.token });
check('seller reads the thread', r.data.messages.length === 1 && r.data.messages[0].body === 'Is it still available?');
check('reading marks messages read', (await api('GET', '/conversations/unread-count', { token: S.token })).data.unread === 0);
check('seller replies', (await api('POST', `/conversations/${convo}/messages`, { token: S.token, body: { body: 'Yes it is' } })).status === 201);
check('stranger cannot read the thread', (await api('GET', `/conversations/${convo}/messages`, { token: BY2.token })).status === 404);
check('empty message rejected', (await api('POST', `/conversations/${convo}/messages`, { token: S.token, body: { body: '   ' } })).status === 400);
r = await api('POST', '/conversations', { token: S.token, body: { productId: p1.id, buyerId: BY2.id } });
check('seller cannot cold-message a non-customer', r.status === 403 && r.err.code === 'NO_ORDER_RELATION');
r = await api('POST', '/conversations', { token: S.token, body: { productId: p1.id, buyerId: BY.id, message: 'Thanks for your order!' } });
check('seller can message a real customer', r.status === 201 && r.data.conversation.buyer_id === BY.id, r.err);
check('conversation list shows other party + last message', (await api('GET', '/conversations', { token: BY.token })).data.conversations.some((c) => c.other_name && c.last_message));

// ----------------------------------------------------------------------------
section('Reviews, notifications, reports');
r = await api('POST', `/products/${p1.id}/reviews`, { token: BY.token, body: { sellerOrderId: so1, rating: 5, body: 'Great phone' } });
check('review from a completed order', r.status === 201, r.err);
check('duplicate review blocked', (await api('POST', `/products/${p1.id}/reviews`, { token: BY.token, body: { sellerOrderId: so1, rating: 4 } })).status === 409);
check('review from a refunded order blocked', (await api('POST', `/products/${p2.id}/reviews`, { token: BY.token, body: { sellerOrderId: so2, rating: 1 } })).status === 403);
check('non-buyer cannot review', (await api('POST', `/products/${p1.id}/reviews`, { token: BY2.token, body: { sellerOrderId: so1, rating: 1 } })).status === 403);
r = await api('GET', `/products/${p1.id}/reviews`);
check('reviews public + summary', r.data.summary.count === 1 && r.data.summary.average === 5);
check('product detail shows seller rating', (await api('GET', `/products/${p1.id}`)).data.product.seller_rating === 5);
r = await api('GET', '/notifications', { token: S.token });
check('seller has notifications (new order, payout available...)', r.data.notifications.length >= 3 && r.data.unread >= 3, r.data.unread);
r = await api('POST', '/notifications/read', { token: S.token, body: {} });
check('mark all read', r.data.unread === 0);
r = await api('POST', '/reports', { token: BY.token, body: { targetType: 'product', targetId: p3.id, reason: 'Suspicious listing' } });
check('report a product', r.status === 201);
check('admin sees report', (await api('GET', '/admin/reports', { token: admin.token })).data.reports.length === 1);

// ----------------------------------------------------------------------------
section('Admin controls, CAD campus, auth edge cases');
r = await api('POST', '/admin/universities', { token: admin.token, body: { countryCode: 'ca', name: 'McGill University', shortName: 'McGill', city: 'Montreal' } });
check('admin adds a university (currency from country)', r.status === 201, r.err);
check('new university appears in registration list', (await api('GET', '/universities')).data.universities.some((u) => u.name === 'McGill University' && u.currency === 'CAD'));
r = await api('POST', '/products', { token: OUT.token, body: { title: 'CAD thing', price: 10, categoryId: electronics.id } });
check('KYC gate applies on every campus (CAD user blocked)', r.status === 403 && r.err.code === 'KYC_REQUIRED', r.err);
r = await api('POST', '/orders/checkout', { token: OUT.token, body: { paymentMethod: 'fiat' } });
check('CAD campus: empty cart check first', r.status === 400);
r = await api('PATCH', `/admin/users/${BY2.id}/status`, { token: admin.token, body: { status: 'suspended' } });
check('admin suspends a user', r.status === 200);
check('suspended user cannot log in', (await api('POST', '/auth/login', { body: { email: BY2.email, password: 'Passw0rdX' } })).status === 403);
check('suspended user token stops working', (await api('GET', '/users/me', { token: BY2.token })).status === 401);
r = await api('POST', '/users/me/change-password', { token: BY.token, body: { currentPassword: 'wrong', newPassword: 'Another1234' } });
check('change password needs the current one', r.status === 401);
r = await api('POST', '/users/me/change-password', { token: BY.token, body: { currentPassword: 'Passw0rdX', newPassword: 'Another1234' } });
check('change password ok', r.status === 200 && (await api('POST', '/auth/login', { body: { email: BY.email, password: 'Another1234' } })).status === 200);
check('unknown route -> JSON 404', (await api('GET', '/nope')).err.code === 'ROUTE_NOT_FOUND');
check('malformed JSON -> 400', (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' })).status === 400);
const errCount = (await q("SELECT 1 FROM audit_logs WHERE action = 'payment.late'")).length;
check('no late-payment incidents recorded', errCount === 0);


// ----------------------------------------------------------------------------
section('Remaining endpoints (coverage + documentation samples)');
check('GET /health', (await api('GET', '/health')).data.status === 'ok');
check('GET /auth/me', (await api('GET', '/auth/me', { token: S.token })).data.user.email === 'seller@t.com');

// --- sessions via the refresh cookie
const lr = await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: S.email, password: 'Passw0rdX' }) });
const ck1 = lr.headers.get('set-cookie');
check('refresh cookie is httpOnly + path-scoped', /HttpOnly/i.test(ck1) && /Path=\/api\/v1\/auth/.test(ck1), ck1);
r = await api('POST', '/auth/refresh', { cookie: ck1.split(';')[0] });
check('refresh returns a new access token', r.status === 200 && r.data.accessToken, r.err);
const ck2 = r.res.headers.get('set-cookie').split(';')[0];
check('old refresh cookie is single-use', (await api('POST', '/auth/refresh', { cookie: ck1.split(';')[0] })).status === 401);
r = await api('POST', '/auth/logout', { cookie: ck2 });
check('logout', r.status === 200);
check('logout-all', (await api('POST', '/auth/logout-all', { token: S.token })).status === 200);

// --- email verification + password reset (tokens are hashed in the DB, so we mint our own)
const U = await api('POST', '/auth/register', { body: { email: 'newuser@t.com', password: 'Passw0rdX', firstName: 'New', lastName: 'User', universityId: uniben.id } });
check('resend verification', (await api('POST', '/auth/resend-verification', { token: U.data.accessToken })).status === 200);
const vt = generateOpaqueToken(32);
await q("INSERT INTO auth_tokens (user_id, type, token_hash, expires_at) VALUES (?, 'email_verify', ?, NOW() + INTERVAL 1 DAY)", [U.data.user.id, vt.hash]);
check('verify email', (await api('POST', '/auth/verify-email', { body: { token: vt.token } })).status === 200);
check('verify link cannot be reused', (await api('POST', '/auth/verify-email', { body: { token: vt.token } })).err?.code === 'LINK_INVALID');
check('forgot password never reveals whether the email exists', (await api('POST', '/auth/forgot-password', { body: { email: 'nobody@t.com' } })).status === 200);
check('forgot password (real email)', (await api('POST', '/auth/forgot-password', { body: { email: 'newuser@t.com' } })).status === 200);
const rt = generateOpaqueToken(32);
await q("INSERT INTO auth_tokens (user_id, type, token_hash, expires_at) VALUES (?, 'password_reset', ?, NOW() + INTERVAL 1 HOUR)", [U.data.user.id, rt.hash]);
check('reset password', (await api('POST', '/auth/reset-password', { body: { token: rt.token, password: 'Reset12345' } })).status === 200);
check('login with the new password', (await api('POST', '/auth/login', { body: { email: 'newuser@t.com', password: 'Reset12345' } })).status === 200);

// --- reads we have not hit yet
check('GET /orders', (await api('GET', '/orders', { token: BY.token })).data.orders.length >= 4);
check('GET /orders/:id', (await api('GET', `/orders/${orderA.id}`, { token: BY.token })).data.order.sellerOrders.length === 2);
check('GET /orders/seller-orders/:id (buyer)', (await api('GET', `/orders/seller-orders/${so1}`, { token: BY.token })).data.sellerOrder.items.length === 1);
check('GET /seller/orders', (await api('GET', '/seller/orders', { token: S.token })).data.orders.length >= 2);
check('GET /seller/orders?status=completed', (await api('GET', '/seller/orders?status=completed', { token: S.token })).data.orders.length === 1);
check('GET /seller/orders?awaitingConfirmation=true', (await api('GET', '/seller/orders?awaitingConfirmation=true', { token: S.token })).status === 200);
check('GET /seller/orders/:id', (await api('GET', `/seller/orders/${so1}`, { token: S.token })).data.sellerOrder.refundRequests.length === 1);
check('GET /wishlist', (await api('GET', '/wishlist', { token: BY.token })).data.items.length === 1);
check('DELETE /wishlist/:productId', (await api('DELETE', `/wishlist/${p3.id}`, { token: BY.token })).data.items.length === 0);
const draft = (await api('POST', '/products', { token: S.token, body: prodBody })).data.product;
check('DELETE /products/:id (soft remove)', (await api('DELETE', `/products/${draft.id}`, { token: S.token })).status === 200);
const imgId = (await api('GET', `/products/${p1.id}`)).data.product.images[1].id;
check('DELETE /products/:id/images/:imageId', (await api('DELETE', `/products/${p1.id}/images/${imgId}`, { token: S.token })).status === 200);

// --- payout accounts
r = await api('POST', '/payouts/accounts', { token: S.token, body: { type: 'bank', bankName: 'Access Bank', accountNumber: '9876543210', accountName: 'Seller Test' } });
const acct2 = r.data.account.id;
check('second account is not default', r.data.account.isDefault === false);
check('POST /payouts/accounts/:id/default', (await api('POST', `/payouts/accounts/${acct2}/default`, { token: S.token })).data.accounts.find((a) => a.id === acct2).isDefault === true);
check('DELETE /payouts/accounts/:id', (await api('DELETE', `/payouts/accounts/${acct2}`, { token: S.token })).status === 200);
check('account with payout history cannot be deleted', (await api('DELETE', `/payouts/accounts/${bankAcct}`, { token: S.token })).err?.code === 'ACCOUNT_IN_USE');
check('GET /payouts', (await api('GET', '/payouts', { token: S.token })).data.payouts.length === 1);
check('GET /payouts/accounts', (await api('GET', '/payouts/accounts', { token: S.token })).data.accounts.length >= 1);
const w = (await api('GET', '/wallets', { token: BY.token })).data.wallets[0];
check('DELETE /wallets/:id', (await api('DELETE', `/wallets/${w.id}`, { token: BY.token })).status === 200);

// --- buyer cancels their own refund request
const soC = (await q('SELECT id FROM seller_orders WHERE order_id = ?', [orderC.id]))[0].id;
await api('POST', `/seller/orders/${soC}/deliver`, { token: S.token });
r = await api('POST', `/orders/seller-orders/${soC}/refund`, { token: BY.token, body: { reason: 'other', details: 'changed my mind' } });
r = await api('POST', `/orders/refunds/${r.data.refund.id}/cancel`, { token: BY.token });
check('buyer cancels refund request -> order back to delivered', r.status === 200 && (await q('SELECT status FROM seller_orders WHERE id = ?', [soC]))[0].status === 'delivered');

// --- XRP refund handled by an admin
await api('POST', '/cart/items', { token: BY.token, body: { productId: p2.id, quantity: 1 } });
r = await api('POST', '/orders/checkout', { token: BY.token, body: { paymentMethod: 'xrp' } });
await api('POST', `/dev/mock-sign/${r.data.payment.xaman.payloadUuid}`);
await api('GET', `/orders/${r.data.order.id}/payment`, { token: BY.token });
const soX = (await q('SELECT id FROM seller_orders WHERE order_id = ?', [r.data.order.id]))[0].id;
r = await api('POST', `/orders/seller-orders/${soX}/refund`, { token: BY.token, body: { reason: 'not_received' } });
const rfX = r.data.refund.id;
r = await api('POST', `/admin/refunds/${rfX}/approve`, { token: admin.token, body: { note: 'Seller unresponsive' } });
check('XRP refund approved but NOT auto-sent', r.status === 200 && r.data.autoRefunded === false, r.data);
check('GET /admin/refunds?status=approved', (await api('GET', '/admin/refunds?status=approved', { token: admin.token })).data.refunds.length >= 2);
check('admin records the manual XRP refund', (await api('POST', `/admin/refunds/${rfX}/mark-paid`, { token: admin.token, body: { txHash: 'F00DBABE' } })).status === 200);
check('cannot mark paid twice', (await api('POST', `/admin/refunds/${rfX}/mark-paid`, { token: admin.token, body: {} })).status === 409);

// --- admin catalog + moderation
r = await api('POST', '/admin/categories', { token: admin.token, body: { name: 'Gadgets', parentId: electronics.id, position: 5 } });
check('POST /admin/categories', r.status === 201);
check('PATCH /admin/categories/:id', (await api('PATCH', `/admin/categories/${r.data.category.id}`, { token: admin.token, body: { name: 'Gadgets & Gear' } })).data.category.name === 'Gadgets & Gear');
check('POST /admin/pickup-points', (await api('POST', '/admin/pickup-points', { token: admin.token, body: { universityId: uniben.id, name: 'Library Steps', description: 'Behind the main library' } })).status === 201);
check('GET /pickup-points', (await api('GET', '/pickup-points', { token: BY.token })).data.pickupPoints.length === 2);
check('PATCH /admin/products/:id (moderation)', (await api('PATCH', `/admin/products/${p3.id}`, { token: admin.token, body: { status: 'removed' } })).status === 200 && (await api('GET', `/products/${p3.id}`)).status === 404);
const mcgill = (await q("SELECT id FROM universities WHERE name = 'McGill University'"))[0].id;
check('PATCH /admin/universities/:id', (await api('PATCH', `/admin/universities/${mcgill}`, { token: admin.token, body: { active: false } })).status === 200);
const rep = (await q('SELECT id FROM reports LIMIT 1'))[0].id;
check('PATCH /admin/reports/:id', (await api('PATCH', `/admin/reports/${rep}`, { token: admin.token, body: { status: 'reviewed' } })).status === 200);
const flag = (await q('SELECT id FROM user_flags LIMIT 1'))[0].id;
check('POST /admin/flags/:id/resolve', (await api('POST', `/admin/flags/${flag}/resolve`, { token: admin.token })).status === 200);
check('GET /admin/users', (await api('GET', '/admin/users?q=seller', { token: admin.token })).data.users.length >= 2);
check('GET /admin/payouts?status=paid', (await api('GET', '/admin/payouts?status=paid', { token: admin.token })).data.payouts.length === 1);
check('GET /admin/kyc?status=approved', (await api('GET', '/admin/kyc?status=approved', { token: admin.token })).data.submissions.length === 2);

if (process.env.RECORD) { fs.writeFileSync(process.env.RECORD, JSON.stringify(samples, (k, v) => (typeof v === 'string' && /^eyJ/.test(v) ? 'eyJhbGciOiJIUzI1NiIs...' : v), 1)); console.log(`recorded ${Object.keys(samples.endpoints).length} endpoints, ${Object.keys(samples.errors).length} error codes`); }

console.log(`\n${pass} passed, ${fail} failed`);
await pool.end();
process.exit(fail ? 1 : 0);
