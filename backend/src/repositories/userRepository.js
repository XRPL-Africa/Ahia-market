import { pool } from '../config/db.js';

// What middleware needs on every authenticated request. Fetched fresh from the DB so
// suspensions and KYC approval take effect immediately, not when the JWT expires.
const AUTH_SELECT = `
  SELECT u.id, u.email, u.role, u.status, u.kyc_status, u.email_verified_at,
         u.university_id, un.currency, c.code AS country_code
  FROM users u
  JOIN universities un ON un.id = u.university_id
  JOIN countries c ON c.id = un.country_id`;

export async function create({ email, phone, passwordHash, universityId }, conn = pool) {
  const [res] = await conn.execute(
    'INSERT INTO users (email, phone, password_hash, university_id) VALUES (?, ?, ?, ?)',
    [email, phone ?? null, passwordHash, universityId],
  );
  return res.insertId;
}

export async function existsByEmail(email, conn = pool) {
  const [rows] = await conn.execute('SELECT 1 FROM users WHERE email = ? LIMIT 1', [email]);
  return rows.length > 0;
}

export async function existsByPhone(phone, conn = pool) {
  const [rows] = await conn.execute('SELECT 1 FROM users WHERE phone = ? LIMIT 1', [phone]);
  return rows.length > 0;
}

export async function findByEmailWithPassword(email, conn = pool) {
  const [rows] = await conn.execute(
    'SELECT id, email, password_hash, status FROM users WHERE email = ? LIMIT 1',
    [email],
  );
  return rows[0] ?? null;
}

export async function findAuthContextById(id, conn = pool) {
  const [rows] = await conn.execute(`${AUTH_SELECT} WHERE u.id = ? LIMIT 1`, [id]);
  return rows[0] ?? null;
}

export async function findPublicById(id, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT u.id, u.email, u.phone, u.role, u.kyc_status, u.email_verified_at, u.created_at,
            p.first_name, p.last_name, p.display_name, p.avatar_url, p.bio, p.campus_location,
            u.university_id, un.name AS university_name, un.short_name AS university_short_name,
            un.currency, c.code AS country_code, c.name AS country_name
     FROM users u
     JOIN profiles p ON p.user_id = u.id
     JOIN universities un ON un.id = u.university_id
     JOIN countries c ON c.id = un.country_id
     WHERE u.id = ? LIMIT 1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function markEmailVerified(id, conn = pool) {
  await conn.execute('UPDATE users SET email_verified_at = NOW() WHERE id = ? AND email_verified_at IS NULL', [id]);
}

export async function updatePassword(id, passwordHash, conn = pool) {
  await conn.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, id]);
}

export async function touchLastLogin(id, conn = pool) {
  await conn.execute('UPDATE users SET last_login_at = NOW() WHERE id = ?', [id]);
}

export async function findPasswordHashById(id, conn = pool) {
  const [rows] = await conn.execute('SELECT password_hash FROM users WHERE id = ? LIMIT 1', [id]);
  return rows[0]?.password_hash ?? null;
}

export async function setPhone(id, phone, conn = pool) {
  await conn.execute('UPDATE users SET phone = ? WHERE id = ?', [phone, id]);
}

export async function setKycStatus(id, status, conn = pool) {
  await conn.execute('UPDATE users SET kyc_status = ? WHERE id = ?', [status, id]);
}

export async function setAccountStatus(id, status, conn = pool) {
  await conn.execute('UPDATE users SET status = ? WHERE id = ?', [status, id]);
}

export async function search({ q, limit, offset }, conn = pool) {
  const like = `%${(q ?? '').replace(/[%_\\]/g, '\\$&')}%`;
  const [rows] = await conn.query(
    `SELECT u.id, u.email, u.phone, u.role, u.status, u.kyc_status, u.university_id, u.created_at, p.display_name
     FROM users u JOIN profiles p ON p.user_id = u.id
     WHERE (? = '%%' OR u.email LIKE ? OR p.display_name LIKE ?)
     ORDER BY u.id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [like, like, like],
  );
  return rows;
}
