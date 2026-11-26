import crypto from 'node:crypto';

export function generateOrderNumber() {
  const t = Date.now().toString(36).toUpperCase();
  const r = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `AH-${t}-${r}`;
}
