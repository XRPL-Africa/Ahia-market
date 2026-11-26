import { pool } from '../config/db.js';

const DEFAULTS = {
  platform_fee_bps: 500,
  refund_window_days: 3,
  auto_confirm_days: 7,
  xrp_quote_ttl_seconds: 300,
  rlusd_quote_ttl_seconds: 900,
  order_expiry_minutes: 30,
};

let cache = null;
let loadedAt = 0;

export async function getSettings() {
  if (cache && Date.now() - loadedAt < 30_000) return cache;
  const [rows] = await pool.query('SELECT `key`, `value` FROM platform_settings');
  const s = { ...DEFAULTS };
  for (const r of rows) if (!Number.isNaN(Number(r.value))) s[r.key] = Number(r.value);
  cache = s;
  loadedAt = Date.now();
  return s;
}
