import { pool } from '../config/db.js';

export async function findOrCreate(buyerId, sellerId, productId, conn = pool) {
  await conn.execute('INSERT IGNORE INTO conversations (buyer_id, seller_id, product_id) VALUES (?, ?, ?)', [buyerId, sellerId, productId]);
  const [rows] = await conn.execute('SELECT id FROM conversations WHERE buyer_id = ? AND seller_id = ? AND product_id = ?', [buyerId, sellerId, productId]);
  return rows[0].id;
}

export async function findById(id, conn = pool) {
  const [rows] = await conn.execute('SELECT * FROM conversations WHERE id = ?', [id]);
  return rows[0] ?? null;
}

export async function listForUser(userId, { limit, offset }) {
  const [rows] = await pool.query(
    `SELECT c.id, c.product_id, c.buyer_id, c.seller_id, c.last_message_at, p.title AS product_title,
            (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY i.position, i.id LIMIT 1) AS product_image,
            other.user_id AS other_user_id, other.display_name AS other_name, other.avatar_url AS other_avatar,
            (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message,
            (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id <> ? AND m.read_at IS NULL) AS unread
     FROM conversations c
     JOIN products p ON p.id = c.product_id
     JOIN profiles other ON other.user_id = IF(c.buyer_id = ?, c.seller_id, c.buyer_id)
     WHERE c.buyer_id = ? OR c.seller_id = ?
     ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [userId, userId, userId, userId],
  );
  return rows;
}

export async function unreadTotal(userId) {
  const [[r]] = await pool.execute(
    `SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE (c.buyer_id = ? OR c.seller_id = ?) AND m.sender_id <> ? AND m.read_at IS NULL`,
    [userId, userId, userId],
  );
  return r.n;
}

// A seller may start a chat with a buyer only if that buyer has actually ordered from them.
export async function hasOrderRelation(sellerId, buyerId, conn = pool) {
  const [rows] = await conn.execute(
    "SELECT 1 FROM seller_orders WHERE seller_id = ? AND buyer_id = ? AND status NOT IN ('awaiting_payment','cancelled') LIMIT 1",
    [sellerId, buyerId],
  );
  return rows.length > 0;
}

export const touch = (id, conn = pool) => conn.execute('UPDATE conversations SET last_message_at = NOW() WHERE id = ?', [id]);
