import { pool } from '../config/db.js';

/*
 * One 'escrow_hold' row per seller_order carries the seller's money through its life:
 *   pending   -> paid by buyer, held until the refund window closes
 *   available -> released, can be withdrawn
 *   paid_out  -> attached to a payout request (payout_id set)
 *   reversed  -> refunded to the buyer
 * 'platform_fee' rows (user_id NULL) follow the same states. 'refund' rows belong to the buyer.
 */
export async function insert({ userId, sellerOrderId, payoutId, currency, amountMinor, kind, status }, conn = pool) {
  const [res] = await conn.execute(
    `INSERT INTO ledger_entries (user_id, seller_order_id, payout_id, currency, amount_minor, kind, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId ?? null, sellerOrderId ?? null, payoutId ?? null, currency, amountMinor, kind, status],
  );
  return res.insertId;
}

export async function setStatusForSellerOrder(sellerOrderId, kind, from, to, conn = pool) {
  const [res] = await conn.execute(
    'UPDATE ledger_entries SET status = ? WHERE seller_order_id = ? AND kind = ? AND status = ?',
    [to, sellerOrderId, kind, from],
  );
  return res.affectedRows;
}

export async function balances(userId, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT currency, status, SUM(amount_minor) AS total
     FROM ledger_entries WHERE user_id = ? AND kind = 'escrow_hold' GROUP BY currency, status`,
    [userId],
  );
  return rows.map((r) => ({ currency: r.currency, status: r.status, total: Number(r.total) }));
}

export async function lockAvailable(userId, currency, conn) {
  const [rows] = await conn.execute(
    `SELECT id, amount_minor FROM ledger_entries
     WHERE user_id = ? AND currency = ? AND kind = 'escrow_hold' AND status = 'available' AND payout_id IS NULL
     FOR UPDATE`,
    [userId, currency],
  );
  return rows;
}

export async function attachPayout(ids, payoutId, conn) {
  await conn.query("UPDATE ledger_entries SET status = 'paid_out', payout_id = ? WHERE id IN (?)", [payoutId, ids]);
}

export async function detachPayout(payoutId, conn) {
  await conn.execute("UPDATE ledger_entries SET status = 'available', payout_id = NULL WHERE payout_id = ?", [payoutId]);
}

export async function findRefundEntry(sellerOrderId, conn = pool) {
  const [rows] = await conn.execute("SELECT * FROM ledger_entries WHERE seller_order_id = ? AND kind = 'refund' LIMIT 1", [sellerOrderId]);
  return rows[0] ?? null;
}

export const setEntryStatus = (id, status, conn = pool) => conn.execute('UPDATE ledger_entries SET status = ? WHERE id = ?', [status, id]);
