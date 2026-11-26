import { pool } from '../config/db.js';

export async function list(conversationId, { beforeId, limit }) {
  const [rows] = await pool.query(
    `SELECT id, sender_id, body, read_at, created_at FROM messages
     WHERE conversation_id = ? ${beforeId ? 'AND id < ?' : ''} ORDER BY id DESC LIMIT ${Number(limit)}`,
    beforeId ? [conversationId, beforeId] : [conversationId],
  );
  return rows.reverse(); // oldest first for display
}

export async function create({ conversationId, senderId, body }, conn = pool) {
  const [res] = await conn.execute('INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?)', [conversationId, senderId, body]);
  return res.insertId;
}

export async function findById(id) {
  const [rows] = await pool.execute('SELECT id, conversation_id, sender_id, body, read_at, created_at FROM messages WHERE id = ?', [id]);
  return rows[0] ?? null;
}

export const markRead = (conversationId, readerId, conn = pool) =>
  conn.execute('UPDATE messages SET read_at = NOW() WHERE conversation_id = ? AND sender_id <> ? AND read_at IS NULL', [conversationId, readerId]);
