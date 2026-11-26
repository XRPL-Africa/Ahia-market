import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';

const BASE = 'https://api.paystack.co';

// ---- mock mode (PAYMENTS_MOCK=true): a charge only "succeeds" after mockMarkPaid(reference)
const mockCharges = new Map(); // reference -> { amountMinor, paid, paidMinor }
// paidMinor lets tests simulate Paystack charging more (fees passed to the customer) or less than requested.
export const mockMarkPaid = (reference, paidMinor) => {
  const c = mockCharges.get(reference);
  if (!c) throw AppError.notFound('Unknown mock reference');
  c.paid = true;
  c.paidMinor = paidMinor ?? c.amountMinor;
};

function secret() {
  if (!env.PAYSTACK_SECRET_KEY) throw new AppError(503, 'Naira payments are not configured', 'PAYMENTS_UNAVAILABLE');
  return env.PAYSTACK_SECRET_KEY;
}

async function call(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${secret()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.status) {
    logger.error('Paystack request failed', { path, status: res.status, message: json?.message });
    throw new AppError(502, 'The payment provider returned an error, please try again', 'PROVIDER_ERROR');
  }
  return json.data;
}

export async function initialize({ email, amountMinor, reference, callbackUrl, metadata }) {
  if (env.PAYMENTS_MOCK) {
    mockCharges.set(reference, { amountMinor, paid: false });
    return { authorizationUrl: `https://mock.paystack.local/pay/${reference}` };
  }
  const d = await call('POST', '/transaction/initialize', {
    email, amount: amountMinor, currency: 'NGN', reference, callback_url: callbackUrl, metadata,
  });
  return { authorizationUrl: d.authorization_url };
}

/**
 * -> { state: 'success' | 'pending' | 'failed', paidMinor, requestedMinor, feesMinor, currency }
 * paidMinor = what the customer was charged. requestedMinor = what WE asked for at initialize. They differ when
 * Paystack's fees are passed on to the customer, so callers must compare against requestedMinor / the order total.
 */
export async function verify(reference) {
  if (env.PAYMENTS_MOCK) {
    const c = mockCharges.get(reference);
    if (!c?.paid) return { state: 'pending' };
    return { state: 'success', paidMinor: c.paidMinor, requestedMinor: c.amountMinor, feesMinor: c.paidMinor - c.amountMinor, currency: 'NGN' };
  }
  const d = await call('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
  const state = d.status === 'success' ? 'success' : ['failed', 'reversed'].includes(d.status) ? 'failed' : 'pending';
  return { state, paidMinor: d.amount, requestedMinor: d.requested_amount ?? null, feesMinor: d.fees ?? null, currency: d.currency };
}

export function verifyWebhookSignature(rawBody, signature) {
  if (!rawBody || !signature || !env.PAYSTACK_SECRET_KEY) return false;
  const expected = crypto.createHmac('sha512', env.PAYSTACK_SECRET_KEY).update(rawBody).digest('hex');
  const a = Buffer.from(expected); const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function refund({ reference, amountMinor }) {
  if (env.PAYMENTS_MOCK) return { ok: true };
  await call('POST', '/refund', { transaction: reference, amount: amountMinor });
  return { ok: true };
}
