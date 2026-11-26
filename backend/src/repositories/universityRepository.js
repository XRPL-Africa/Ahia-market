import { pool } from '../config/db.js';

const SELECT = `
  SELECT un.id, un.name, un.short_name, un.city, un.currency,
         c.code AS country_code, c.name AS country_name
  FROM universities un
  JOIN countries c ON c.id = un.country_id`;

export async function listActive(conn = pool) {
  const [rows] = await conn.execute(`${SELECT} WHERE un.is_active = 1 ORDER BY c.name, un.name`);
  return rows;
}

export async function findActiveById(id, conn = pool) {
  const [rows] = await conn.execute(`${SELECT} WHERE un.id = ? AND un.is_active = 1`, [id]);
  return rows[0] ?? null;
}

export async function create({ countryCode, name, shortName, city }, conn = pool) {
  const [[country]] = await conn.execute('SELECT id, currency FROM countries WHERE code = ?', [countryCode]);
  if (!country) return null;
  const [res] = await conn.execute(
    'INSERT INTO universities (country_id, name, short_name, city, currency) VALUES (?, ?, ?, ?, ?)',
    [country.id, name, shortName ?? null, city ?? null, country.currency],
  );
  return res.insertId;
}
export const setActive = (id, active, conn = pool) => conn.execute('UPDATE universities SET is_active = ? WHERE id = ?', [active ? 1 : 0, id]);
