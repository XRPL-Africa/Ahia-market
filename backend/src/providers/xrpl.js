import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

// "RLUSD" is longer than 3 characters, so the ledger stores it as 40 hex characters.
export const RLUSD_CURRENCY_HEX = '524C555344000000000000000000000000000000';
const PARTIAL_PAYMENT_FLAG = 0x00020000;
const isRlusdCode = (c) => c === 'RLUSD' || String(c).toUpperCase() === RLUSD_CURRENCY_HEX;

/**
 * Exact decimal string -> integer micro-units (6 decimals), rounded down. Handles the scientific notation the
 * ledger may use for token values ("1e-7"). Returns null for anything that is not a plain decimal number.
 */
export function decimalToMicro(value) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(String(value).trim());
  if (!m) return null;
  const [, sign, int, frac = '', exp = '0'] = m;
  const digits = BigInt(int + frac);
  const shift = Number(exp) - frac.length + 6; // power of ten that turns the value into micro-units
  const micro = shift >= 0 ? digits * 10n ** BigInt(shift) : digits / 10n ** BigInt(-shift);
  return sign ? -micro : micro;
}

/**
 * Independent on-ledger check of a payment. We never trust the wallet app's claim alone: the transaction must be
 * validated, successful, sent to OUR address with OUR destination tag, and must have DELIVERED at least what we asked
 * for (delivered_amount defeats partial payments). For RLUSD the delivered token must also be RLUSD *from Ripple's
 * issuer*: anyone can issue a token called "RLUSD", so checking the issuer is what makes the payment real.
 *
 * currency: 'RLUSD' (expectedMinor = micro-RLUSD) or 'XRP' (expectedMinor = drops; kept for older orders)
 * -> { state: 'success' | 'pending' | 'failed', sender?, reason? }
 */
export async function verifyPayment({ txHash, currency, expectedMinor, destination, destinationTag }) {
  if (env.PAYMENTS_MOCK) {
    return txHash.startsWith('MOCK') ? { state: 'success', sender: 'rMockBuyerAccount1111111111111111' } : { state: 'failed', reason: 'unknown mock transaction' };
  }
  let result;
  try {
    const res = await fetch(env.XRPL_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'tx', params: [{ transaction: txHash, binary: false }] }),
      signal: AbortSignal.timeout(15_000),
    });
    result = (await res.json())?.result;
  } catch (err) {
    logger.warn('XRPL lookup failed', { error: err.message });
    return { state: 'pending', reason: 'ledger unreachable' };
  }

  if (!result || result.error === 'txnNotFound') return { state: 'pending', reason: 'transaction not found yet' };
  if (result.error) return { state: 'failed', reason: result.error };
  if (!result.validated) return { state: 'pending', reason: 'not validated yet' };
  if (result.TransactionType !== 'Payment') return { state: 'failed', reason: 'not a Payment' };
  if (result.meta?.TransactionResult !== 'tesSUCCESS') return { state: 'failed', reason: result.meta?.TransactionResult ?? 'failed' };
  if (result.Destination !== destination) return { state: 'failed', reason: 'wrong destination' };
  if (Number(result.DestinationTag) !== Number(destinationTag)) return { state: 'failed', reason: 'wrong destination tag' };

  let delivered = result.meta?.delivered_amount ?? result.meta?.DeliveredAmount;
  if (delivered === undefined || delivered === 'unavailable') {
    if (Number(result.Flags ?? 0) & PARTIAL_PAYMENT_FLAG) return { state: 'failed', reason: 'partial payment without delivered_amount' };
    delivered = result.Amount; // not a partial payment, so Amount is what arrived
  }

  if (currency === 'XRP') {
    if (typeof delivered !== 'string') return { state: 'failed', reason: 'not an XRP payment' }; // an issued token is an object
    if (BigInt(delivered) < BigInt(expectedMinor)) return { state: 'failed', reason: 'underpaid' };
  } else if (currency === 'RLUSD') {
    if (!delivered || typeof delivered !== 'object') return { state: 'failed', reason: 'not an RLUSD payment' };
    if (!isRlusdCode(delivered.currency) || delivered.issuer !== env.RLUSD_ISSUER) return { state: 'failed', reason: 'wrong currency or issuer' };
    const micro = decimalToMicro(delivered.value);
    if (micro === null || micro < BigInt(expectedMinor)) return { state: 'failed', reason: 'underpaid' };
  } else {
    return { state: 'failed', reason: `unsupported currency ${currency}` };
  }
  return { state: 'success', sender: result.Account };
}
