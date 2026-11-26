import { pool } from '../config/db.js';

export async function listAll(conn = pool) {
  const [rows] = await conn.execute('SELECT id, parent_id, name, slug, icon, position FROM categories ORDER BY position, name');
  return rows;
}

export async function findById(id, conn = pool) {
  const [rows] = await conn.execute('SELECT id, parent_id, name, slug, icon, position FROM categories WHERE id = ?', [id]);
  return rows[0] ?? null;
}

export async function create({ parentId, name, slug, icon, position }, conn = pool) {
  const [res] = await conn.execute(
    'INSERT INTO categories (parent_id, name, slug, icon, position) VALUES (?, ?, ?, ?, ?)',
    [parentId ?? null, name, slug, icon ?? null, position ?? 0],
  );
  return res.insertId;
}

export async function update(id, { name, icon, position, parentId }, conn = pool) {
  const sets = []; const params = [];
  if (name !== undefined) { sets.push('name = ?'); params.push(name); }
  if (icon !== undefined) { sets.push('icon = ?'); params.push(icon); }
  if (position !== undefined) { sets.push('position = ?'); params.push(position); }
  if (parentId !== undefined) { sets.push('parent_id = ?'); params.push(parentId); }
  if (sets.length) await conn.execute(`UPDATE categories SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}
