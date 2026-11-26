import { pool } from '../config/db.js';

export async function create({ sellerOrderId, productId, reviewerId, sellerId, rating, body }, conn = pool) {
  const [res] = await conn.execute(
    'INSERT INTO reviews (seller_order_id, product_id, reviewer_id, seller_id, rating, body) VALUES (?, ?, ?, ?, ?, ?)',
    [sellerOrderId, productId, reviewerId, sellerId, rating, body ?? null],
  );
  return res.insertId;
}

export async function listForProduct(productId, { limit, offset }) {
  const [rows] = await pool.query(
    `SELECT r.id, r.rating, r.body, r.created_at, p.display_name AS reviewer_name, p.avatar_url AS reviewer_avatar
     FROM reviews r JOIN profiles p ON p.user_id = r.reviewer_id
     WHERE r.product_id = ? ORDER BY r.id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [productId],
  );
  const [[s]] = await pool.execute('SELECT COUNT(*) AS count, AVG(rating) AS average FROM reviews WHERE product_id = ?', [productId]);
  return { rows, summary: { count: s.count, average: s.average == null ? null : Number(Number(s.average).toFixed(2)) } };
}

// A buyer may review a product only from their own paid, delivered order that contains it.
export async function reviewableOrder(sellerOrderId, buyerId, productId, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT so.seller_id FROM seller_orders so
     JOIN order_items oi ON oi.seller_order_id = so.id AND oi.product_id = ?
     WHERE so.id = ? AND so.buyer_id = ? AND so.status IN ('delivered', 'completed')`,
    [productId, sellerOrderId, buyerId],
  );
  return rows[0] ?? null;
}
