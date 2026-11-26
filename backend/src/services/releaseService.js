import { withTransaction } from '../config/db.js';
import { logger } from '../config/logger.js';
import * as orderRepository from '../repositories/orderRepository.js';
import * as ledgerRepository from '../repositories/ledgerRepository.js';
import * as flagRepository from '../repositories/flagRepository.js';
import { notify } from './notificationService.js';
import { audit } from './auditService.js';

/**
 * Moves a delivered order's money from "pending" to "available" once its release_at has passed.
 * Orders with an open refund request are in status 'refund_requested', so this never touches them.
 */
export async function release(sellerOrderId) {
  const result = await withTransaction(async (conn) => {
    if (!(await orderRepository.claimRelease(sellerOrderId, conn))) return null; // someone else got it, or not due
    const so = await orderRepository.getSellerOrderRow(sellerOrderId, conn);
    await ledgerRepository.setStatusForSellerOrder(sellerOrderId, 'escrow_hold', 'pending', 'available', conn);
    await ledgerRepository.setStatusForSellerOrder(sellerOrderId, 'platform_fee', 'pending', 'available', conn);
    if (so.auto_completed) {
      await flagRepository.create({
        userId: so.buyer_id, sellerOrderId, reason: 'no_receipt_confirmation',
        note: 'Did not confirm receipt in time; seller was paid automatically.',
      }, conn);
    }
    await audit({ action: so.auto_completed ? 'order.auto_release' : 'order.release', entityType: 'seller_order', entityId: sellerOrderId }, conn);
    return so;
  });

  if (result) {
    await notify(result.seller_id, 'payout_available', 'Payment released', 'Funds from a completed order are now available to withdraw.', { sellerOrderId: sellerOrderId });
    if (result.auto_completed) {
      await notify(result.buyer_id, 'account_flagged', 'Order auto-completed', 'You did not confirm receipt in time, so the seller was paid and your account was flagged.', { sellerOrderId });
    }
  }
  return Boolean(result);
}

export async function releaseDue() {
  let n = 0;
  for (const id of await orderRepository.dueForRelease()) {
    try { if (await release(id)) n += 1; } catch (err) { logger.error('Release failed', { sellerOrderId: id, error: err.message }); }
  }
  if (n) logger.info(`Released ${n} order(s)`);
  return n;
}
