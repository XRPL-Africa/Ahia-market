import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const ROOT = path.resolve(env.UPLOAD_DIR);
export const PUBLIC_DIR = path.join(ROOT, 'public');
const PRIVATE_DIR = path.join(ROOT, 'private');

// Trust file contents, not the client-supplied mime type.
const SIGNATURES = [
  { ext: 'jpg', mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', mime: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', mime: 'image/webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
  { ext: 'pdf', mime: 'application/pdf', test: (b) => b.subarray(0, 4).toString() === '%PDF' },
];

export const IMAGE_TYPES = ['jpg', 'png', 'webp'];
export const DOC_TYPES = ['jpg', 'png', 'webp', 'pdf'];

export function sniff(buffer) {
  if (!buffer || buffer.length < 12) return null;
  return SIGNATURES.find((s) => s.test(buffer)) ?? null;
}

/** visibility 'public' -> served at /uploads/<key>; 'private' -> only readable through authorised endpoints. */
export async function saveFile(file, { visibility, folder, allow = IMAGE_TYPES }) {
  const type = sniff(file?.buffer);
  if (!type || !allow.includes(type.ext)) {
    throw AppError.badRequest(`Unsupported file type. Allowed: ${allow.join(', ')}`, 'UNSUPPORTED_FILE');
  }
  const base = visibility === 'public' ? PUBLIC_DIR : PRIVATE_DIR;
  const dir = path.join(base, folder);
  await fs.mkdir(dir, { recursive: true });
  const name = `${crypto.randomUUID()}.${type.ext}`;
  await fs.writeFile(path.join(dir, name), file.buffer);
  const key = `${folder}/${name}`;
  return { key, mime: type.mime, url: visibility === 'public' ? `${env.PUBLIC_API_URL}/uploads/${key}` : null };
}

function safeResolve(base, key) {
  const resolved = path.resolve(base, key);
  if (!resolved.startsWith(base + path.sep)) throw AppError.badRequest('Invalid file key', 'INVALID_KEY');
  return resolved;
}

export const privatePath = (key) => safeResolve(PRIVATE_DIR, key);

export async function deletePublicByUrl(url) {
  try {
    const prefix = `${env.PUBLIC_API_URL}/uploads/`;
    if (!url?.startsWith(prefix)) return;
    await fs.unlink(safeResolve(PUBLIC_DIR, url.slice(prefix.length)));
  } catch { /* already gone */ }
}
