import { pool } from '../config/db.js';

// ---- refresh tokens (only the SHA-256 hash is stored)
export async function createRefreshToken({ userId, tokenHash, expiresAt, userAgent, ip }, conn = pool) {
  const [res] = await conn.execute(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip) VALUES (?, ?, ?, ?, ?)',
    [userId, tokenHash, expiresAt, userAgent ?? null, ip ?? null],
  );
  return res.insertId;
}

export async function findRefreshByHash(tokenHash, conn = pool) {
  const [rows] = await conn.execute(
    'SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = ? LIMIT 1',
    [tokenHash],
  );
  return rows[0] ?? null;
}

// Returns true only for the caller that actually revoked it.
export async function revokeRefresh(id, conn = pool) {
  const [res] = await conn.execute(
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL',
    [id],
  );
  return res.affectedRows === 1;
}

export async function revokeAllRefreshForUser(userId, conn = pool) {
  await conn.execute(
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
    [userId],
  );
}

// ---- one-time tokens: email verification and password reset
export async function createAuthToken({ userId, type, tokenHash, expiresAt }, conn = pool) {
  await conn.execute(
    'INSERT INTO auth_tokens (user_id, type, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    [userId, type, tokenHash, expiresAt],
  );
}

export async function findValidAuthToken(tokenHash, type, conn = pool) {
  const [rows] = await conn.execute(
    `SELECT id, user_id FROM auth_tokens
     WHERE token_hash = ? AND type = ? AND used_at IS NULL AND expires_at > NOW() LIMIT 1`,
    [tokenHash, type],
  );
  return rows[0] ?? null;
}

export async function markAuthTokenUsed(id, conn = pool) {
  const [res] = await conn.execute(
    'UPDATE auth_tokens SET used_at = NOW() WHERE id = ? AND used_at IS NULL',
    [id],
  );
  return res.affectedRows === 1;
}

export async function invalidateUserAuthTokens(userId, type, conn = pool) {
  await conn.execute(
    'UPDATE auth_tokens SET used_at = NOW() WHERE user_id = ? AND type = ? AND used_at IS NULL',
    [userId, type],
  );
}
