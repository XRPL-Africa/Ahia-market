import { pool } from '../config/db.js';

export async function create({ reporterId, targetType, targetId, reason, details }) {
  const [res] = await pool.execute(
    'INSERT INTO reports (reporter_id, target_type, target_id, reason, details) VALUES (?, ?, ?, ?, ?)',
    [reporterId, targetType, targetId, reason, details ?? null],
  );
  return res.insertId;
}
export async function list({ status, limit, offset }) {
  const [rows] = await pool.query(
    `SELECT r.*, p.display_name AS reporter_name FROM reports r JOIN profiles p ON p.user_id = r.reporter_id
     WHERE r.status = ? ORDER BY r.id ASC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [status],
  );
  return rows;
}
export const setStatus = (id, status) => pool.execute('UPDATE reports SET status = ? WHERE id = ?', [status, id]);
