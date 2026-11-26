import { env, isProd } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';
import { hashToken } from '../utils/tokens.js';
import * as templates from './emailTemplates.js';

const MAX_ATTEMPTS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const maskEmail = (e) => { const [u, d] = String(e).split('@'); return `${u?.[0] ?? '?'}***@${d ?? '?'}`; };

/**
 * Sends one email through Resend.
 * - Retries on 429 / 5xx / network errors (3 attempts, honouring Retry-After). Never retries other 4xx
 *   (bad key, unverified domain, invalid address): those will not fix themselves.
 * - Every retry carries the same Idempotency-Key, so a timeout followed by a retry cannot deliver twice.
 * - Throws AppError EMAIL_SEND_FAILED when it finally gives up. Callers decide whether the user needs to know.
 * Without RESEND_API_KEY (development only) nothing is sent; `devLink` is printed so you can click through.
 */
export async function sendMail({ kind, to, subject, html, text, idempotencyKey, devLink }) {
  if (!env.RESEND_API_KEY) {
    if (isProd) throw new AppError(503, 'Email is not configured', 'EMAIL_NOT_CONFIGURED'); // env validation normally prevents this
    logger.info(`[mail:${kind}] would send "${subject}" to ${to} (RESEND_API_KEY not set)${devLink ? `\n  ${devLink}` : ''}`);
    return { id: null, skipped: true };
  }

  const payload = JSON.stringify({
    from: env.MAIL_FROM, to: [to], subject, html, text,
    ...(env.MAIL_REPLY_TO ? { reply_to: env.MAIL_REPLY_TO } : {}),
  });

  let reason = 'unknown';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let waitMs = 500 * 3 ** (attempt - 1);
    try {
      const res = await fetch(`${env.RESEND_API_URL}/emails`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: payload,
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        logger.info('Email sent', { kind, to: maskEmail(to), id: body.id, attempt });
        return { id: body.id ?? null };
      }
      const err = await res.json().catch(() => null);
      reason = `HTTP ${res.status}${err?.name ? ` ${err.name}` : ''}${err?.message ? `: ${err.message}` : ''}`;
      if (!(res.status === 429 || res.status >= 500)) break; // permanent failure
      const retryAfter = Number(res.headers.get('retry-after'));
      if (Number.isFinite(retryAfter)) waitMs = Math.min(retryAfter * 1000, 5000);
    } catch (err) {
      reason = `network: ${err.name === 'TimeoutError' ? 'timed out' : err.message}`;
    }
    if (attempt < MAX_ATTEMPTS) await sleep(waitMs);
  }

  logger.error('Email send failed', { kind, to: maskEmail(to), reason });
  throw new AppError(502, 'Could not send the email, please try again shortly', 'EMAIL_SEND_FAILED');
}

// The idempotency key comes from the one-time token, so retrying the same message is safe but a NEW link is a new email.
const keyFor = (kind, token) => `${kind}-${hashToken(token).slice(0, 40)}`;

export function sendVerificationEmail(to, token, { name } = {}) {
  const link = `${env.CLIENT_URL}/verify-email?token=${token}`;
  return sendMail({ kind: 'verify-email', to, ...templates.verifyEmail({ name, link }), idempotencyKey: keyFor('verify', token), devLink: link });
}

export function sendPasswordResetEmail(to, token, { name } = {}) {
  const link = `${env.CLIENT_URL}/reset-password?token=${token}`;
  return sendMail({ kind: 'password-reset', to, ...templates.passwordReset({ name, link }), idempotencyKey: keyFor('reset', token), devLink: link });
}
