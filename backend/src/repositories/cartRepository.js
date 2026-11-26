import { pool } from '../config/db.js';

export async function ensureCart(userId, conn = pool) {
  await conn.execute('INSERT IGNORE INTO carts (user_id) VALUES (?)', [userId]);
  const [rows] = await conn.execute('SELECT id FROM carts WHERE user_id = ?', [userId]);
  return rows[0].id;
}

export async function listItems(cartId, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT ci.product_id, ci.quantity, p.title, p.price_minor, p.currency, p.stock, p.status,
            p.university_id, p.seller_id, pr.display_name AS seller_name,
            (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY i.position, i.id LIMIT 1) AS image_url
     FROM cart_items ci
     JOIN products p ON p.id = ci.product_id
     JOIN profiles pr ON pr.user_id = p.seller_id
     WHERE ci.cart_id = ? ORDER BY ci.id`,
    [cartId],
  );
  return rows;
}

export async function getItem(cartId, productId, conn = pool) {
  const [rows] = await conn.execute('SELECT quantity FROM cart_items WHERE cart_id = ? AND product_id = ?', [cartId, productId]);
  return rows[0] ?? null;
}

export const upsertItem = (cartId, productId, quantity, conn = pool) =>
  conn.execute(
    `INSERT INTO cart_items (cart_id, product_id, quantity) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)`,
    [cartId, productId, quantity],
  );

export const deleteItem = (cartId, productId, conn = pool) =>
  conn.execute('DELETE FROM cart_items WHERE cart_id = ? AND product_id = ?', [cartId, productId]);

export const clear = (cartId, conn = pool) => conn.execute('DELETE FROM cart_items WHERE cart_id = ?', [cartId]);

export async function deleteProductsForUser(userId, productIds, conn = pool) {
  if (!productIds.length) return;
  await conn.query(
    'DELETE ci FROM cart_items ci JOIN carts c ON c.id = ci.cart_id WHERE c.user_id = ? AND ci.product_id IN (?)',
    [userId, productIds],
  );
}
