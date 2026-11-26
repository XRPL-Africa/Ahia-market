import { pool } from '../config/db.js';

export async function create({ sellerOrderId, requestedBy, reason, details }, conn = pool) {
  const [res] = await conn.execute(
    'INSERT INTO refund_requests (seller_order_id, requested_by, reason, details) VALUES (?, ?, ?, ?)',
    [sellerOrderId, requestedBy, reason, details ?? null],
  );
  return res.insertId;
}
export async function lockById(id, conn) {
  const [rows] = await conn.execute('SELECT * FROM refund_requests WHERE id = ? FOR UPDATE', [id]);
  return rows[0] ?? null;
}
export async function findById(id, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM refund_requests WHERE id = ?', [id]);
  return rows[0] ?? null;
}
export async function hasOpen(sellerOrderId, conn = pool) {
  const [rows] = await conn.execute("SELECT 1 FROM refund_requests WHERE seller_order_id = ? AND status = 'open' LIMIT 1", [sellerOrderId]);
  return rows.length > 0;
}
export async function resolve(id, { status, resolvedBy, note }, conn = pool) {
  const [r] = await conn.execute(
    "UPDATE refund_requests SET status = ?, resolved_by = ?, resolution_note = ?, resolved_at = NOW() WHERE id = ? AND status = 'open'",
    [status, resolvedBy ?? null, note ?? null, id],
  );
  return r.affectedRows === 1;
}
export async function list({ status, limit, offset }) {
  const [rows] = await pool.query(
    `SELECT r.id, r.seller_order_id, r.reason, r.details, r.status, r.created_at,
            so.settle_currency, so.settle_gross_minor, so.order_id,
            bp.display_name AS buyer_name, sp.display_name AS seller_name
     FROM refund_requests r
     JOIN seller_orders so ON so.id = r.seller_order_id
     JOIN profiles bp ON bp.user_id = so.buyer_id
     JOIN profiles sp ON sp.user_id = so.seller_id
     WHERE r.status = ? ORDER BY r.id ASC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [status],
  );
  return rows;
}
