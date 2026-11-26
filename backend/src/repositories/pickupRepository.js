import { pool } from '../config/db.js';

export async function listForUniversity(universityId, conn = pool) {
  const [rows] = await conn.execute(
    'SELECT id, name, description FROM pickup_points WHERE university_id = ? AND is_active = 1 ORDER BY name',
    [universityId],
  );
  return rows;
}
export async function findForUniversity(id, universityId, conn = pool) {
  const [rows] = await conn.execute('SELECT id, name FROM pickup_points WHERE id = ? AND university_id = ? AND is_active = 1', [id, universityId]);
  return rows[0] ?? null;
}
export async function create({ universityId, name, description }, conn = pool) {
  const [res] = await conn.execute('INSERT INTO pickup_points (university_id, name, description) VALUES (?, ?, ?)', [universityId, name, description ?? null]);
  return res.insertId;
}
