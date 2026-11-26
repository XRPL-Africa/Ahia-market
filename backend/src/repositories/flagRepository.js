import { pool } from '../config/db.js';

export async function create({ userId, sellerOrderId, reason, note }, conn = pool) {
  await conn.execute('INSERT INTO user_flags (user_id, seller_order_id, reason, note) VALUES (?, ?, ?, ?)', [userId, sellerOrderId ?? null, reason, note ?? null]);
}
export async function list({ unresolvedOnly, limit, offset }) {
  const [rows] = await pool.query(
    `SELECT f.id, f.user_id, f.seller_order_id, f.reason, f.note, f.created_at, f.resolved_at, p.display_name, u.email
     FROM user_flags f JOIN users u ON u.id = f.user_id JOIN profiles p ON p.user_id = u.id
     ${unresolvedOnly ? 'WHERE f.resolved_at IS NULL' : ''} ORDER BY f.id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
  );
  return rows;
}
export const resolve = (id) => pool.execute('UPDATE user_flags SET resolved_at = NOW() WHERE id = ? AND resolved_at IS NULL', [id]);
