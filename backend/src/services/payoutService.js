import { withTransaction } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { decrypt } from '../utils/crypto.js';
import { offsetOf } from '../validators/common.js';
import * as payoutRepository from '../repositories/payoutRepository.js';
import * as payoutAccountRepository from '../repositories/payoutAccountRepository.js';
import * as ledgerRepository from '../repositories/ledgerRepository.js';
import { notify } from './notificationService.js';
import { audit } from './auditService.js';

/** Withdraw everything available in the currency of the chosen account. */
export async function request(user, { payoutAccountId }) {
  if (user.kyc_status !== 'approved') throw AppError.forbidden('Complete ID verification first', 'KYC_REQUIRED');
  const account = await payoutAccountRepository.find(user.id, payoutAccountId);
  if (!account) throw AppError.notFound('Payout account not found');

  const payoutId = await withTransaction(async (conn) => {
    const entries = await ledgerRepository.lockAvailable(user.id, account.currency, conn);
    if (!entries.length) throw AppError.badRequest(`You have no available ${account.currency} balance to withdraw`, 'NOTHING_TO_WITHDRAW');
    const total = entries.reduce((s, e) => s + Number(e.amount_minor), 0);
    const id = await payoutRepository.create({ userId: user.id, payoutAccountId, currency: account.currency, amountMinor: total }, conn);
    await ledgerRepository.attachPayout(entries.map((e) => e.id), id, conn);
    await audit({ actorId: user.id, action: 'payout.request', entityType: 'payout', entityId: id, meta: { currency: account.currency, total } }, conn);
    return id;
  });
  return payoutRepository.findById(payoutId);
}

export const listMine = (user, q) => payoutRepository.listForUser(user.id, { limit: q.limit, offset: offsetOf(q) });

// ---------------- admin
export async function adminList(q) {
  const rows = await payoutRepository.listAdmin({ status: q.status, limit: q.limit, offset: offsetOf(q) });
  return rows.map(({ account_number_enc, ...r }) => ({ ...r, accountNumber: account_number_enc ? decrypt(account_number_enc) : null }));
}

async function transition(adminId, id, from, to, extra, action) {
  const payout = await withTransaction(async (conn) => {
    const p = await payoutRepository.lockById(id, conn);
    if (!p) throw AppError.notFound('Payout not found');
    if (!from.includes(p.status)) throw AppError.conflict(`Payout is ${p.status}`, 'INVALID_STATE');
    await payoutRepository.setStatus(id, { status: to, ...extra }, conn);
    if (to === 'failed') await ledgerRepository.detachPayout(id, conn); // funds go back to "available"
    await audit({ actorId: adminId, action, entityType: 'payout', entityId: id, meta: extra }, conn);
    return p;
  });
  return payout;
}

export const markProcessing = (adminId, id) => transition(adminId, id, ['requested'], 'processing', {}, 'payout.processing');

export async function markPaid(adminId, id, { providerRef, xrpTxHash }) {
  const p = await transition(adminId, id, ['requested', 'processing'], 'paid', { providerRef, xrpTxHash }, 'payout.paid');
  await notify(p.user_id, 'payout_paid', 'Payout sent', `Your ${p.currency} payout has been sent.`, { payoutId: id });
}

export async function markFailed(adminId, id, reason) {
  const p = await transition(adminId, id, ['requested', 'processing'], 'failed', { failureReason: reason }, 'payout.failed');
  await notify(p.user_id, 'payout_failed', 'Payout failed', `${reason}. The funds are back in your available balance.`, { payoutId: id });
}
