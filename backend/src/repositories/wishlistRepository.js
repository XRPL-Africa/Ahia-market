import { pool } from '../config/db.js';

export async function list(userId, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT p.id, p.title, p.price_minor, p.currency, p.status, p.stock, w.added_at,
            (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY i.position, i.id LIMIT 1) AS image_url
     FROM wishlist_items w JOIN products p ON p.id = w.product_id
     WHERE w.user_id = ? ORDER BY w.added_at DESC`,
    [userId],
  );
  return rows;
}
export const add = (userId, productId, conn = pool) =>
  conn.execute('INSERT IGNORE INTO wishlist_items (user_id, product_id) VALUES (?, ?)', [userId, productId]);
export const remove = (userId, productId, conn = pool) =>
  conn.execute('DELETE FROM wishlist_items WHERE user_id = ? AND product_id = ?', [userId, productId]);
