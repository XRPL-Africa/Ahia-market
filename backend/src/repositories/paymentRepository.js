import { pool } from '../config/db.js';

export async function create(p, conn = pool) {
  const [res] = await conn.execute(
    `INSERT INTO payments (order_id, provider, provider_ref, currency, amount_minor, status, quote_rate, quote_expires_at, xrp_dest_tag)
     VALUES (?, ?, ?, ?, ?, 'initiated', ?, ?, ?)`,
    [p.orderId, p.provider, p.providerRef, p.currency, p.amountMinor, p.quoteRate ?? null, p.quoteExpiresAt, p.xrpDestTag ?? null],
  );
  return res.insertId;
}

export async function setPending(id, { xummPayloadUuid } = {}, conn = pool) {
  await conn.execute("UPDATE payments SET status = 'pending', xumm_payload_uuid = ? WHERE id = ? AND status = 'initiated'", [xummPayloadUuid ?? null, id]);
}

export async function findLatestByOrder(orderId, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1', [orderId]);
  return rows[0] ?? null;
}

export async function findByRef(provider, ref, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM payments WHERE provider = ? AND provider_ref = ? LIMIT 1', [provider, ref]);
  return rows[0] ?? null;
}

export async function markSucceeded(id, { xrpTxHash, xrpSenderAddress, raw } = {}, conn = pool) {
  const [res] = await conn.execute(
    `UPDATE payments SET status = 'succeeded', paid_at = NOW(), xrp_tx_hash = ?, xrp_sender_address = ?, raw_payload = ?
     WHERE id = ? AND status IN ('initiated', 'pending')`,
    [xrpTxHash ?? null, xrpSenderAddress ?? null, raw ? JSON.stringify(raw) : null, id],
  );
  return res.affectedRows === 1;
}

export const setStatus = (id, status, conn = pool) => conn.execute('UPDATE payments SET status = ? WHERE id = ?', [status, id]);
