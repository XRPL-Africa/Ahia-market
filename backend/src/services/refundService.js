import { withTransaction } from '../config/db.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';
import * as orderRepository from '../repositories/orderRepository.js';
import * as refundRepository from '../repositories/refundRepository.js';
import * as ledgerRepository from '../repositories/ledgerRepository.js';
import * as paymentRepository from '../repositories/paymentRepository.js';
import * as paystack from '../providers/paystack.js';
import { notify } from './notificationService.js';
import { audit } from './auditService.js';

const priorStatus = (so) => (so.delivered_at ? 'delivered' : so.shipped_at ? 'shipped' : 'paid');

/** Buyer asks for a refund. Freezes the payout until an admin decides. */
export async function request(user, sellerOrderId, { reason, details }) {
  const { so, refundId } = await withTransaction(async (conn) => {
    const so = await orderRepository.lockSellerOrder(sellerOrderId, conn);
    if (!so || so.buyer_id !== user.id) throw AppError.notFound('Order not found');
    if (!['paid', 'shipped', 'delivered'].includes(so.status)) {
      throw AppError.conflict(
        so.status === 'completed' ? 'The refund window for this order has closed' : 'A refund cannot be requested for this order right now',
        'REFUND_NOT_ALLOWED',
      );
    }
    if (so.status === 'delivered' && so.release_at && new Date(so.release_at) <= new Date()) {
      throw AppError.conflict('The refund window for this order has closed', 'REFUND_WINDOW_CLOSED');
    }
    const refundId = await refundRepository.create({ sellerOrderId, requestedBy: user.id, reason, details }, conn);
    await orderRepository.setSellerOrderStatus(sellerOrderId, 'refund_requested', conn);
    return { so, refundId };
  });
  await notify(so.seller_id, 'refund_requested', 'A buyer requested a refund', 'Your payout for this order is on hold until it is resolved.', { sellerOrderId, refundId });
  await audit({ actorId: user.id, action: 'refund.request', entityType: 'refund_request', entityId: refundId, meta: { reason } });
  return refundRepository.findById(refundId);
}

export async function cancelByBuyer(user, refundId) {
  await withTransaction(async (conn) => {
    const rr = await refundRepository.lockById(refundId, conn);
    if (!rr || rr.requested_by !== user.id) throw AppError.notFound('Refund request not found');
    const so = await orderRepository.lockSellerOrder(rr.seller_order_id, conn);
    if (!(await refundRepository.resolve(refundId, { status: 'cancelled', resolvedBy: user.id }, conn))) {
      throw AppError.conflict('This request is no longer open', 'ALREADY_RESOLVED');
    }
    await orderRepository.setSellerOrderStatus(so.id, priorStatus(so), conn);
  });
}

export async function approve(adminId, refundId, note) {
  const { so, rr } = await withTransaction(async (conn) => {
    const rr = await refundRepository.lockById(refundId, conn);
    if (!rr) throw AppError.notFound('Refund request not found');
    const so = await orderRepository.lockSellerOrder(rr.seller_order_id, conn);
    if (!(await refundRepository.resolve(refundId, { status: 'approved', resolvedBy: adminId, note }, conn))) {
      throw AppError.conflict('This request was already resolved', 'ALREADY_RESOLVED');
    }
    await orderRepository.setSellerOrderStatus(so.id, 'refunded', conn);
    // Seller's held money and the platform fee are cancelled; the buyer is owed the full amount they paid for this part.
    await ledgerRepository.setStatusForSellerOrder(so.id, 'escrow_hold', 'pending', 'reversed', conn);
    await ledgerRepository.setStatusForSellerOrder(so.id, 'platform_fee', 'pending', 'reversed', conn);
    await ledgerRepository.insert({ userId: so.buyer_id, sellerOrderId: so.id, currency: so.settle_currency, amountMinor: so.settle_gross_minor, kind: 'refund', status: 'pending' }, conn);
    await audit({ actorId: adminId, action: 'refund.approve', entityType: 'refund_request', entityId: refundId }, conn);
    return { so, rr };
  });

  // Naira payments are refunded through Paystack automatically. RLUSD/XRP refunds are sent by an admin (see markPaid).
  let auto = false;
  if (so.settle_currency === 'NGN') {
    try {
      const payment = await paymentRepository.findLatestByOrder(so.order_id);
      if (payment?.provider === 'paystack') {
        await paystack.refund({ reference: payment.provider_ref, amountMinor: Number(so.settle_gross_minor) });
        const entry = await ledgerRepository.findRefundEntry(so.id);
        await ledgerRepository.setEntryStatus(entry.id, 'paid_out');
        auto = true;
      }
    } catch (err) {
      logger.error('Automatic refund failed, left pending for manual handling', { refundId, error: err.message });
    }
  }
  await notify(so.buyer_id, 'refund_approved', 'Refund approved', auto ? 'Your refund has been sent to your original payment method.' : 'Your refund is being processed.', { sellerOrderId: so.id });
  await notify(so.seller_id, 'refund_approved_seller', 'Refund approved for a buyer', 'This order was refunded; no payout will be made for it.', { sellerOrderId: so.id });
  return { autoRefunded: auto };
}

export async function reject(adminId, refundId, note) {
  const so = await withTransaction(async (conn) => {
    const rr = await refundRepository.lockById(refundId, conn);
    if (!rr) throw AppError.notFound('Refund request not found');
    const so = await orderRepository.lockSellerOrder(rr.seller_order_id, conn);
    if (!(await refundRepository.resolve(refundId, { status: 'rejected', resolvedBy: adminId, note }, conn))) {
      throw AppError.conflict('This request was already resolved', 'ALREADY_RESOLVED');
    }
    const back = priorStatus(so);
    await orderRepository.setSellerOrderStatus(so.id, back, conn);
    if (back === 'delivered') await orderRepository.releaseNow(so.id, conn); // dispute is over: release on the next job run
    await audit({ actorId: adminId, action: 'refund.reject', entityType: 'refund_request', entityId: refundId }, conn);
    return so;
  });
  await notify(so.buyer_id, 'refund_rejected', 'Refund request declined', note ?? null, { sellerOrderId: so.id });
}

/** For RLUSD/XRP refunds an admin sends from the platform wallet, then records it here. */
export async function markPaid(adminId, refundId, txHash) {
  const rr = await refundRepository.findById(refundId);
  if (!rr || rr.status !== 'approved') throw AppError.conflict('Only approved refunds can be marked as paid', 'INVALID_STATE');
  const entry = await ledgerRepository.findRefundEntry(rr.seller_order_id);
  if (!entry || entry.status !== 'pending') throw AppError.conflict('Refund is not pending', 'INVALID_STATE');
  await ledgerRepository.setEntryStatus(entry.id, 'paid_out');
  await audit({ actorId: adminId, action: 'refund.mark_paid', entityType: 'refund_request', entityId: refundId, meta: { txHash } });
}

export const adminList = (q) => refundRepository.list(q);
