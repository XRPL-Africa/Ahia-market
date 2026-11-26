import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';

const BASE = 'https://xumm.app/api/v1/platform';

// ---- mock mode: a payload is "signed" only after mockSign(uuid)
const mockPayloads = new Map();
export function mockSign(uuid, account = 'rMockBuyerAccount1111111111111111') {
  const p = mockPayloads.get(uuid);
  if (!p) throw AppError.notFound('Unknown mock payload');
  Object.assign(p, { signed: true, resolved: true, txid: `MOCK${crypto.randomBytes(30).toString('hex').toUpperCase()}`, account });
  return p.txid;
}

async function call(method, path, body) {
  if (!env.XUMM_API_KEY || !env.XUMM_API_SECRET) throw new AppError(503, 'XRP payments are not configured', 'PAYMENTS_UNAVAILABLE');
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'X-API-Key': env.XUMM_API_KEY, 'X-API-Secret': env.XUMM_API_SECRET, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.error) {
    logger.error('Xaman request failed', { path, status: res.status, error: json?.error?.message });
    throw new AppError(502, 'Could not reach the Xaman wallet service, please try again', 'PROVIDER_ERROR');
  }
  return json;
}

const normalize = (j) => ({
  resolved: Boolean(j.meta?.resolved),
  signed: Boolean(j.meta?.signed),
  cancelled: Boolean(j.meta?.cancelled),
  expired: Boolean(j.meta?.expired),
  txid: j.response?.txid ?? null,
  account: j.response?.account ?? null,
  identifier: j.custom_meta?.identifier ?? null,
});

/**
 * Ask the buyer's Xaman app to sign a Payment to the platform address.
 * `amount` is the XRPL Amount field: a string of drops for XRP, or { currency, issuer, value } for an issued token like RLUSD.
 */
export async function createPaymentPayload({ destination, amount, destinationTag, identifier, expireSeconds, returnUrl }) {
  if (env.PAYMENTS_MOCK) {
    const uuid = crypto.randomUUID();
    mockPayloads.set(uuid, { signed: false, resolved: false, txid: null, account: null, identifier });
    return { uuid, deeplink: `https://xumm.app/sign/${uuid}`, qrPng: `https://xumm.app/sign/${uuid}_q.png` };
  }
  const j = await call('POST', '/payload', {
    txjson: { TransactionType: 'Payment', Destination: destination, Amount: amount, DestinationTag: destinationTag },
    options: { expire: Math.max(1, Math.ceil(expireSeconds / 60)), return_url: { web: returnUrl } },
    custom_meta: { identifier, instruction: 'Pay for your Ahia order' },
  });
  return { uuid: j.uuid, deeplink: j.next?.always, qrPng: j.refs?.qr_png };
}

export async function getPayload(uuid) {
  if (env.PAYMENTS_MOCK) {
    const p = mockPayloads.get(uuid);
    if (!p) throw AppError.notFound('Payload not found');
    return { resolved: p.resolved, signed: p.signed, cancelled: false, expired: false, txid: p.txid, account: p.account, identifier: p.identifier };
  }
  return normalize(await call('GET', `/payload/${uuid}`));
}

/** "Connect wallet": the user signs a SignIn request, which reveals their r-address. */
export async function createSignInPayload({ identifier, returnUrl }) {
  if (env.PAYMENTS_MOCK) {
    const uuid = crypto.randomUUID();
    mockPayloads.set(uuid, { signed: false, resolved: false, txid: null, account: null, identifier });
    return { uuid, deeplink: `https://xumm.app/sign/${uuid}`, qrPng: `https://xumm.app/sign/${uuid}_q.png` };
  }
  const j = await call('POST', '/payload', {
    txjson: { TransactionType: 'SignIn' },
    options: { expire: 5, return_url: { web: returnUrl } },
    custom_meta: { identifier },
  });
  return { uuid: j.uuid, deeplink: j.next?.always, qrPng: j.refs?.qr_png };
}
