import { pool } from '../config/db.js';

export async function create(a, conn = pool) {
  const [res] = await conn.execute(
    `INSERT INTO payout_accounts (user_id, type, currency, bank_name, bank_code, account_number_enc, account_name, xrp_address, xrp_dest_tag, is_default)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [a.userId, a.type, a.currency, a.bankName ?? null, a.bankCode ?? null, a.accountNumberEnc ?? null, a.accountName ?? null, a.xrpAddress ?? null, a.xrpDestTag ?? null, a.isDefault ? 1 : 0],
  );
  return res.insertId;
}
export async function list(userId, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM payout_accounts WHERE user_id = ? ORDER BY is_default DESC, id', [userId]);
  return rows;
}
export async function find(userId, id, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM payout_accounts WHERE id = ? AND user_id = ?', [id, userId]);
  return rows[0] ?? null;
}
export async function findById(id, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM payout_accounts WHERE id = ?', [id]);
  return rows[0] ?? null;
}
export const remove = (userId, id, conn = pool) => conn.execute('DELETE FROM payout_accounts WHERE id = ? AND user_id = ?', [id, userId]);
export const clearDefault = (userId, currency, conn = pool) => conn.execute('UPDATE payout_accounts SET is_default = 0 WHERE user_id = ? AND currency = ?', [userId, currency]);
export const setDefault = (id, conn = pool) => conn.execute('UPDATE payout_accounts SET is_default = 1 WHERE id = ?', [id]);
