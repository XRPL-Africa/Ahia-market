import crypto from 'node:crypto';

// Opaque random token (sent to client) and its SHA-256 hash (stored in DB).
export function generateOpaqueToken(bytes = 48) {
  const token = crypto.randomBytes(bytes).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}
