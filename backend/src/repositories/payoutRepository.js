import { pool } from '../config/db.js';

export async function create({ userId, payoutAccountId, currency, amountMinor }, conn = pool) {
  const [res] = await conn.execute(
    'INSERT INTO payouts (user_id, payout_account_id, currency, amount_minor) VALUES (?, ?, ?, ?)',
    [userId, payoutAccountId, currency, amountMinor],
  );
  return res.insertId;
}
export async function lockById(id, conn) {
  const [rows] = await conn.execute('SELECT * FROM payouts WHERE id = ? FOR UPDATE', [id]);
  return rows[0] ?? null;
}
export async function findById(id, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM payouts WHERE id = ?', [id]);
  return rows[0] ?? null;
}
export async function listForUser(userId, { limit, offset }) {
  const [rows] = await pool.query(
    `SELECT id, currency, amount_minor, status, requested_at, completed_at, failure_reason
     FROM payouts WHERE user_id = ? ORDER BY id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [userId],
  );
  return rows;
}
export async function listAdmin({ status, limit, offset }) {
  const [rows] = await pool.query(
    `SELECT po.id, po.user_id, po.currency, po.amount_minor, po.status, po.requested_at, p.display_name, u.email,
            pa.type AS account_type, pa.bank_name, pa.bank_code, pa.account_name, pa.account_number_enc, pa.xrp_address, pa.xrp_dest_tag
     FROM payouts po JOIN users u ON u.id = po.user_id JOIN profiles p ON p.user_id = u.id
     JOIN payout_accounts pa ON pa.id = po.payout_account_id
     WHERE po.status = ? ORDER BY po.id ASC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [status],
  );
  return rows;
}
export async function setStatus(id, { status, providerRef, xrpTxHash, failureReason }, conn = pool) {
  await conn.execute(
    `UPDATE payouts SET status = ?, provider_ref = COALESCE(?, provider_ref), xrp_tx_hash = COALESCE(?, xrp_tx_hash),
       failure_reason = ?, completed_at = IF(? IN ('paid','failed'), NOW(), completed_at) WHERE id = ?`,
    [status, providerRef ?? null, xrpTxHash ?? null, failureReason ?? null, status, id],
  );
}
