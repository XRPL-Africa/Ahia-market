import { pool } from '../config/db.js';

export async function list(userId, conn = pool) {
  const [rows] = await conn.execute('SELECT id, address, connected_at, last_used_at FROM xrp_wallets WHERE user_id = ? ORDER BY id', [userId]);
  return rows;
}
export const upsert = (userId, address, conn = pool) =>
  conn.execute(
    'INSERT INTO xrp_wallets (user_id, address, last_used_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE last_used_at = NOW()',
    [userId, address],
  );
export const remove = (userId, id, conn = pool) => conn.execute('DELETE FROM xrp_wallets WHERE user_id = ? AND id = ?', [userId, id]);
