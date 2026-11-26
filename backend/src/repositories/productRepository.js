import { pool } from '../config/db.js';

const SORTS = {
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'p.price_minor ASC, p.id DESC',
  price_desc: 'p.price_minor DESC, p.id DESC',
};

const CARD_SELECT = `
  SELECT p.id, p.title, p.price_minor, p.currency, p.condition_type, p.stock, p.status, p.created_at,
         p.university_id, un.short_name AS university_short_name, un.name AS university_name,
         p.seller_id, pr.display_name AS seller_name, pr.avatar_url AS seller_avatar,
         p.category_id, c.name AS category_name,
         (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY i.position, i.id LIMIT 1) AS image_url
  FROM products p
  JOIN universities un ON un.id = p.university_id
  JOIN profiles pr ON pr.user_id = p.seller_id
  JOIN categories c ON c.id = p.category_id`;

const escapeLike = (s) => s.replace(/[%_\\]/g, '\\$&');

export async function search(f, conn = pool) {
  const where = []; const params = [];
  if (f.statuses?.length) { where.push(`p.status IN (${f.statuses.map(() => '?').join(',')})`); params.push(...f.statuses); }
  if (f.universityId) { where.push('p.university_id = ?'); params.push(f.universityId); }
  if (f.sellerId) { where.push('p.seller_id = ?'); params.push(f.sellerId); }
  if (f.categoryIds?.length) { where.push(`p.category_id IN (${f.categoryIds.map(() => '?').join(',')})`); params.push(...f.categoryIds); }
  if (f.q) { const like = `%${escapeLike(f.q)}%`; where.push('(p.title LIKE ? OR p.description LIKE ?)'); params.push(like, like); }
  if (f.minPriceMinor != null) { where.push('p.price_minor >= ?'); params.push(f.minPriceMinor); }
  if (f.maxPriceMinor != null) { where.push('p.price_minor <= ?'); params.push(f.maxPriceMinor); }
  if (f.condition) { where.push('p.condition_type = ?'); params.push(f.condition); }

  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = SORTS[f.sort] ?? SORTS.newest;
  const [rows] = await conn.query(`${CARD_SELECT} ${w} ORDER BY ${order} LIMIT ${Number(f.limit)} OFFSET ${Number(f.offset)}`, params);
  const [[{ total }]] = await conn.query(`SELECT COUNT(*) AS total FROM products p ${w}`, params);
  return { rows, total };
}

export async function findById(id, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT p.*, un.name AS university_name, un.short_name AS university_short_name,
            pr.display_name AS seller_name, pr.avatar_url AS seller_avatar, u.kyc_status AS seller_kyc_status,
            c.name AS category_name,
            (SELECT AVG(r.rating) FROM reviews r WHERE r.seller_id = p.seller_id) AS seller_rating,
            (SELECT COUNT(*) FROM reviews r WHERE r.seller_id = p.seller_id) AS seller_review_count
     FROM products p
     JOIN universities un ON un.id = p.university_id
     JOIN users u ON u.id = p.seller_id
     JOIN profiles pr ON pr.user_id = p.seller_id
     JOIN categories c ON c.id = p.category_id
     WHERE p.id = ?`,
    [id],
  );
  const p = rows[0];
  if (!p) return null;
  const [images] = await conn.execute('SELECT id, url, position FROM product_images WHERE product_id = ? ORDER BY position, id', [id]);
  return {
    ...p,
    seller_rating: p.seller_rating == null ? null : Number(Number(p.seller_rating).toFixed(2)),
    images,
  };
}

export async function create(p, conn = pool) {
  const [res] = await conn.execute(
    `INSERT INTO products (seller_id, university_id, category_id, title, description, price_minor, currency, condition_type, stock, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
    [p.sellerId, p.universityId, p.categoryId, p.title, p.description ?? null, p.priceMinor, p.currency, p.condition, p.stock],
  );
  return res.insertId;
}

const UPDATABLE = { title: 'title', description: 'description', categoryId: 'category_id', priceMinor: 'price_minor', condition: 'condition_type', stock: 'stock', status: 'status' };

export async function update(id, input, conn = pool) {
  const sets = []; const params = [];
  for (const [k, col] of Object.entries(UPDATABLE)) if (input[k] !== undefined) { sets.push(`${col} = ?`); params.push(input[k]); }
  if (sets.length) await conn.execute(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export const incrementViews = (id) => pool.execute('UPDATE products SET view_count = view_count + 1 WHERE id = ?', [id]);

export async function imageCount(productId, conn = pool) {
  const [[r]] = await conn.execute('SELECT COUNT(*) AS n FROM product_images WHERE product_id = ?', [productId]);
  return r.n;
}
export async function addImage(productId, url, position, conn = pool) {
  await conn.execute('INSERT INTO product_images (product_id, url, position) VALUES (?, ?, ?)', [productId, url, position]);
}
export async function findImage(productId, imageId, conn = pool) {
  const [rows] = await conn.execute('SELECT id, url FROM product_images WHERE id = ? AND product_id = ?', [imageId, productId]);
  return rows[0] ?? null;
}
export const deleteImage = (id, conn = pool) => conn.execute('DELETE FROM product_images WHERE id = ?', [id]);

// ---- checkout helpers (always called inside a transaction)
export async function lockByIds(ids, conn) {
  const sorted = [...ids].sort((a, b) => a - b); // consistent order avoids deadlocks
  const [rows] = await conn.query(
    `SELECT id, seller_id, university_id, title, price_minor, currency, stock, status
     FROM products WHERE id IN (?) ORDER BY id FOR UPDATE`,
    [sorted],
  );
  return rows;
}
export async function setStock(id, stock, status, conn) {
  await conn.execute('UPDATE products SET stock = ?, status = ? WHERE id = ?', [stock, status, id]);
}
export async function restoreStock(id, qty, conn) {
  await conn.execute(
    `UPDATE products SET stock = stock + ?, status = IF(status = 'sold_out', 'active', status) WHERE id = ?`,
    [qty, id],
  );
}
export async function firstImage(productId, conn = pool) {
  const [rows] = await conn.execute('SELECT url FROM product_images WHERE product_id = ? ORDER BY position, id LIMIT 1', [productId]);
  return rows[0]?.url ?? null;
}
