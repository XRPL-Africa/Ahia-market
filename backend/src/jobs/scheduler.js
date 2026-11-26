import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { releaseDue } from '../services/releaseService.js';
import { expireStale } from '../services/paymentService.js';

// Simple in-process timers. Run ONE instance of the API (or move these to a worker) so jobs don't overlap.
// The jobs are idempotent (atomic claims), so an accidental overlap is safe but wasteful.
function every(name, ms, fn) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await fn(); } catch (err) { logger.error(`Job ${name} failed`, { error: err.message }); } finally { running = false; }
  };
  const t = setInterval(tick, ms);
  t.unref();
  return tick;
}

export function startJobs() {
  if (!env.JOBS_ENABLED) { logger.info('Background jobs disabled'); return; }
  every('release-due-orders', 60_000, releaseDue);
  every('expire-stale-payments', 60_000, expireStale);
  logger.info('Background jobs started (release, expiry)');
}
