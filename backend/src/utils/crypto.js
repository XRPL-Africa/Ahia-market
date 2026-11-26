import crypto from 'node:crypto';
import { env } from '../config/env.js';

const key = Buffer.from(env.DATA_ENCRYPTION_KEY, 'hex');

// AES-256-GCM. Stored layout: iv(12) | authTag(16) | ciphertext
export function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function decrypt(buf) {
  if (!buf) return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}

export const last4 = (plain) => (plain ? `****${String(plain).slice(-4)}` : null);
