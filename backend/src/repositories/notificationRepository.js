import { pool } from '../config/db.js';

export async function create({ userId, type, title, body, data }, conn = pool) {
  await conn.execute(
    'INSERT INTO notifications (user_id, type, title, body, data) VALUES (?, ?, ?, ?, ?)',
    [userId, type, title, body ?? null, data ? JSON.stringify(data) : null],
  );
}

export async function list(userId, { unreadOnly, limit, offset }) {
  const where = unreadOnly ? 'AND read_at IS NULL' : '';
  const [rows] = await pool.query(
    `SELECT id, type, title, body, data, read_at, created_at FROM notifications
     WHERE user_id = ? ${where} ORDER BY id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [userId],
  );
  return rows;
}

export async function unreadCount(userId) {
  const [[r]] = await pool.execute('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', [userId]);
  return r.n;
}

export async function markRead(userId, ids) {
  if (!ids?.length) {
    await pool.execute('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [userId]);
    return;
  }
  await pool.query('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL AND id IN (?)', [userId, ids]);
}
