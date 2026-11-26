import { pool } from '../config/db.js';

// ---------------- creation
export async function createOrder(o, conn = pool) {
  const [res] = await conn.execute(
    `INSERT INTO orders (order_number, buyer_id, university_id, price_currency, payment_currency, payment_method,
                         subtotal_minor, total_paid_minor, fx_rate)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [o.orderNumber, o.buyerId, o.universityId, o.priceCurrency, o.paymentCurrency, o.paymentMethod, o.subtotalMinor, o.totalPaidMinor, o.fxRate ?? null],
  );
  return res.insertId;
}

export async function createSellerOrder(s, conn = pool) {
  const [res] = await conn.execute(
    `INSERT INTO seller_orders (order_id, seller_id, buyer_id, subtotal_minor, settle_currency, settle_gross_minor,
                                fee_bps, fee_minor, seller_net_minor, pickup_point_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [s.orderId, s.sellerId, s.buyerId, s.subtotalMinor, s.settleCurrency, s.settleGrossMinor, s.feeBps, s.feeMinor, s.sellerNetMinor, s.pickupPointId ?? null],
  );
  return res.insertId;
}

export const createItem = (i, conn = pool) =>
  conn.execute(
    `INSERT INTO order_items (seller_order_id, product_id, title_snapshot, image_snapshot, unit_price_minor, quantity)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [i.sellerOrderId, i.productId, i.title, i.image ?? null, i.unitPriceMinor, i.quantity],
  );

// ---------------- reads / locks
export async function lockOrder(id, conn) {
  const [rows] = await conn.execute('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id]);
  return rows[0] ?? null;
}
export async function getOrder(id, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM orders WHERE id = ?', [id]);
  return rows[0] ?? null;
}
export async function sellerOrdersOf(orderId, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM seller_orders WHERE order_id = ? ORDER BY id', [orderId]);
  return rows;
}
export async function lockSellerOrder(id, conn) {
  const [rows] = await conn.execute('SELECT * FROM seller_orders WHERE id = ? FOR UPDATE', [id]);
  return rows[0] ?? null;
}
export async function getSellerOrderRow(id, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM seller_orders WHERE id = ?', [id]);
  return rows[0] ?? null;
}
// Serialises one buyer's checkouts. Locking the user row (a single record lock) instead of scanning orders
// FOR UPDATE avoids gap locks, which deadlock when two buyers with no orders yet insert at the same time.
export const lockBuyer = (userId, conn) => conn.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);

export async function pendingOrderIdsOfBuyer(userId, conn) {
  const [rows] = await conn.execute("SELECT id FROM orders WHERE buyer_id = ? AND status = 'pending_payment' ORDER BY id", [userId]);
  return rows.map((r) => r.id);
}
export async function itemsOfOrder(orderId, conn) {
  const [rows] = await conn.execute(
    `SELECT oi.product_id, oi.quantity FROM order_items oi JOIN seller_orders so ON so.id = oi.seller_order_id
     WHERE so.order_id = ? ORDER BY oi.product_id`,
    [orderId],
  );
  return rows;
}

async function attachItems(sellerOrders) {
  if (!sellerOrders.length) return sellerOrders;
  const [items] = await pool.query(
    `SELECT id, seller_order_id, product_id, title_snapshot AS title, image_snapshot AS image, unit_price_minor, quantity
     FROM order_items WHERE seller_order_id IN (?) ORDER BY id`,
    [sellerOrders.map((s) => s.id)],
  );
  return sellerOrders.map((s) => ({ ...s, items: items.filter((i) => i.seller_order_id === s.id) }));
}

const SO_SELECT = `
  SELECT so.*, o.order_number, o.payment_method, o.payment_currency, o.status AS order_status,
         sp.display_name AS seller_name, sp.avatar_url AS seller_avatar,
         bp.display_name AS buyer_name, bp.avatar_url AS buyer_avatar,
         pp.name AS pickup_point
  FROM seller_orders so
  JOIN orders o ON o.id = so.order_id
  JOIN profiles sp ON sp.user_id = so.seller_id
  JOIN profiles bp ON bp.user_id = so.buyer_id
  LEFT JOIN pickup_points pp ON pp.id = so.pickup_point_id`;

export async function getOrderDetail(orderId) {
  const order = await getOrder(orderId);
  if (!order) return null;
  const [sos] = await pool.execute(`${SO_SELECT} WHERE so.order_id = ? ORDER BY so.id`, [orderId]);
  return { ...order, sellerOrders: await attachItems(sos) };
}

export async function getSellerOrderDetail(id) {
  const [rows] = await pool.execute(`${SO_SELECT} WHERE so.id = ?`, [id]);
  if (!rows[0]) return null;
  const [withItems] = await attachItems(rows);
  const [refunds] = await pool.execute(
    'SELECT id, reason, details, status, resolution_note, created_at, resolved_at FROM refund_requests WHERE seller_order_id = ? ORDER BY id DESC',
    [id],
  );
  return { ...withItems, refundRequests: refunds };
}

export async function listBuyerOrders(buyerId, { limit, offset }) {
  const [rows] = await pool.query(
    `SELECT o.id, o.order_number, o.status, o.payment_method, o.payment_currency, o.price_currency,
            o.subtotal_minor, o.total_paid_minor, o.created_at, o.paid_at,
            (SELECT COUNT(*) FROM seller_orders so WHERE so.order_id = o.id) AS seller_count
     FROM orders o WHERE o.buyer_id = ? ORDER BY o.id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [buyerId],
  );
  const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM orders WHERE buyer_id = ?', [buyerId]);
  return { rows, total };
}

export async function listSellerOrders(sellerId, { statuses, awaitingConfirmation, limit, offset }) {
  const where = ['so.seller_id = ?']; const params = [sellerId];
  if (statuses?.length) { where.push('so.status IN (?)'); params.push(statuses); }
  else where.push("so.status NOT IN ('awaiting_payment', 'cancelled')");
  if (awaitingConfirmation) { where.push("so.buyer_confirmed_at IS NULL AND so.status IN ('paid','shipped','delivered','refund_requested')"); }
  const w = where.join(' AND ');
  const [rows] = await pool.query(`${SO_SELECT} WHERE ${w} ORDER BY so.id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`, params);
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM seller_orders so WHERE ${w}`, params);
  return { rows: await attachItems(rows), total };
}

// ---------------- status transitions (each returns true only if THIS call made the change)
export const setOrderStatus = (id, status, conn = pool) => conn.execute('UPDATE orders SET status = ? WHERE id = ?', [status, id]);
export const markOrderPaid = (id, conn = pool) => conn.execute("UPDATE orders SET status = 'paid', paid_at = NOW() WHERE id = ?", [id]);
export const setSellerOrderStatus = (id, status, conn = pool) => conn.execute('UPDATE seller_orders SET status = ? WHERE id = ?', [status, id]);
export const setSellerOrdersStatusByOrder = (orderId, status, conn = pool) => conn.execute('UPDATE seller_orders SET status = ? WHERE order_id = ?', [status, orderId]);

export async function markShipped(id, conn = pool) {
  const [r] = await conn.execute("UPDATE seller_orders SET status = 'shipped', shipped_at = NOW() WHERE id = ? AND status = 'paid'", [id]);
  return r.affectedRows === 1;
}
export async function markDelivered(id, autoConfirmDays, conn = pool) {
  const [r] = await conn.execute(
    `UPDATE seller_orders SET status = 'delivered', delivered_at = NOW(), release_at = DATE_ADD(NOW(), INTERVAL ? DAY)
     WHERE id = ? AND status IN ('paid', 'shipped')`,
    [autoConfirmDays, id],
  );
  return r.affectedRows === 1;
}
// Buyer confirms: refund window (default 3 days) starts now, but never later than the 7-day auto-release.
export async function confirmReceipt(id, windowDays, conn = pool) {
  const [r] = await conn.execute(
    `UPDATE seller_orders
     SET buyer_confirmed_at = NOW(),
         release_at = LEAST(COALESCE(release_at, DATE_ADD(NOW(), INTERVAL ? DAY)), DATE_ADD(NOW(), INTERVAL ? DAY))
     WHERE id = ? AND status = 'delivered' AND buyer_confirmed_at IS NULL`,
    [windowDays, windowDays, id],
  );
  return r.affectedRows === 1;
}
export async function claimRelease(id, conn = pool) {
  const [r] = await conn.execute(
    `UPDATE seller_orders
     SET status = 'completed', completed_at = NOW(), auto_completed = IF(buyer_confirmed_at IS NULL, 1, 0)
     WHERE id = ? AND status = 'delivered' AND release_at <= NOW()`,
    [id],
  );
  return r.affectedRows === 1;
}
export async function releaseNow(id, conn = pool) {
  await conn.execute('UPDATE seller_orders SET release_at = NOW() WHERE id = ?', [id]);
}

// ---------------- job queries
export async function dueForRelease(limit = 100) {
  const [rows] = await pool.query(`SELECT id FROM seller_orders WHERE status = 'delivered' AND release_at <= NOW() ORDER BY release_at LIMIT ${Number(limit)}`);
  return rows.map((r) => r.id);
}
export async function expiredPendingOrderIds(limit = 50) {
  const [rows] = await pool.query(
    `SELECT o.id FROM orders o
     JOIN payments p ON p.id = (SELECT MAX(id) FROM payments WHERE order_id = o.id)
     WHERE o.status = 'pending_payment' AND p.quote_expires_at < NOW() ORDER BY o.id LIMIT ${Number(limit)}`,
  );
  return rows.map((r) => r.id);
}
