import { pool } from '../config/db.js';

export async function create({ userId, idType, idNumberEnc, fileKey, selfieKey }, conn = pool) {
  const [res] = await conn.execute(
    'INSERT INTO kyc_submissions (user_id, id_type, id_number_enc, file_key, selfie_key) VALUES (?, ?, ?, ?, ?)',
    [userId, idType, idNumberEnc, fileKey, selfieKey ?? null],
  );
  return res.insertId;
}

export async function latestForUser(userId, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT id, id_type, status, rejection_reason, submitted_at, reviewed_at
     FROM kyc_submissions WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
    [userId],
  );
  return rows[0] ?? null;
}

export async function findById(id, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT k.*, p.display_name, u.email, u.university_id
     FROM kyc_submissions k JOIN users u ON u.id = k.user_id JOIN profiles p ON p.user_id = u.id
     WHERE k.id = ?`,
    [id],
  );
  return rows[0] ?? null;
}

export async function list({ status, limit, offset }, conn = pool) {
  const [rows] = await conn.query(
    `SELECT k.id, k.user_id, k.id_type, k.status, k.submitted_at, k.reviewed_at, p.display_name, u.email
     FROM kyc_submissions k JOIN users u ON u.id = k.user_id JOIN profiles p ON p.user_id = u.id
     WHERE k.status = ? ORDER BY k.id ASC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [status],
  );
  return rows;
}

// true only for the reviewer who actually moved it out of 'pending'
export async function review(id, { status, reviewerId, reason }, conn = pool) {
  const [res] = await conn.execute(
    `UPDATE kyc_submissions SET status = ?, reviewed_by = ?, rejection_reason = ?, reviewed_at = NOW()
     WHERE id = ? AND status = 'pending'`,
    [status, reviewerId, reason ?? null, id],
  );
  return res.affectedRows === 1;
}
