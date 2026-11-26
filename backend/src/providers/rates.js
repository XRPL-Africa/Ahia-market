import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';

const cache = new Map(); // currency -> { rate, at }
const MOCK_RATES = { NGN: 1000, CAD: 1 };

/**
 * Fiat units per 1 RLUSD (e.g. 1,500 NGN per RLUSD). RLUSD is a USD stablecoin, so this is essentially the
 * USD->NGN / USD->CAD rate. Source: CoinGecko ("ripple-usd"), cached for 60 seconds.
 */
export async function getFiatPerRlusd(currency) {
  const override = currency === 'NGN' ? env.RLUSD_RATE_NGN : currency === 'CAD' ? env.RLUSD_RATE_CAD : null;
  if (override) return override;
  if (env.PAYMENTS_MOCK) return MOCK_RATES[currency];

  const hit = cache.get(currency);
  if (hit && Date.now() - hit.at < 60_000) return hit.rate;
  try {
    const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=ripple-usd&vs_currencies=ngn,cad', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rate = (await res.json())?.['ripple-usd']?.[currency.toLowerCase()];
    if (!rate) throw new Error('rate missing in response');
    cache.set(currency, { rate, at: Date.now() });
    return rate;
  } catch (err) {
    logger.error('RLUSD rate fetch failed', { error: err.message });
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.rate; // briefly tolerate a stale quote
    throw new AppError(503, 'The RLUSD price is temporarily unavailable, try again shortly', 'RATE_UNAVAILABLE');
  }
}
