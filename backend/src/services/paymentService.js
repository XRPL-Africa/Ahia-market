import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { withTransaction } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import * as orderRepository from '../repositories/orderRepository.js';
import * as paymentRepository from '../repositories/paymentRepository.js';
import * as ledgerRepository from '../repositories/ledgerRepository.js';
import * as cartRepository from '../repositories/cartRepository.js';
import * as walletRepository from '../repositories/walletRepository.js';
import * as paystack from '../providers/paystack.js';
import * as xaman from '../providers/xaman.js';
import * as xrpl from '../providers/xrpl.js';
import { cancelOrder } from './orderService.js';
import { notify } from './notificationService.js';
import { audit } from './auditService.js';

const platformAddress = () => env.XRP_PLATFORM_ADDRESS ?? 'rMockPlatformAddress11111111111111';

/**
 * Ask the provider what really happened. Never trusts the client.
 * -> { state: 'success'|'pending'|'failed', terminal?, reason?, evidence? }
 * terminal = the buyer will never be able to complete THIS payment (cancelled/expired/declined)
 */
async function checkProvider(payment) {
  if (payment.provider === 'paystack') {
    const v = await paystack.verify(payment.provider_ref);
    if (v.state === 'success') {
      const expected = Number(payment.amount_minor);
      const raw = { paidMinor: v.paidMinor, requestedMinor: v.requestedMinor, feesMinor: v.feesMinor };
      // Paystack's `amount` is what the customer was CHARGED. It exceeds what we requested when Paystack's fees are
      // passed on to the customer, so "paid == expected" would wrongly reject real payments. The rule is: right
      // currency, we asked for the order total, and we received at least that much.
      const ok = v.currency === payment.currency && v.paidMinor >= expected && (v.requestedMinor == null || v.requestedMinor >= expected);
      if (ok) {
        if (v.paidMinor > expected) logger.info('Paystack charged more than the order total (fees passed to customer)', { orderId: payment.order_id, ...raw, expected });
        return { state: 'success', evidence: { raw } };
      }
      return { state: 'failed', terminal: false, review: true, reason: `paid ${v.paidMinor} ${v.currency} (requested ${v.requestedMinor ?? 'n/a'}), expected ${expected} ${payment.currency}` };
    }
    return v.state === 'failed' ? { state: 'failed', terminal: true, reason: 'declined' } : { state: 'pending' };
  }

  if (payment.provider === 'xaman_xrpl') {
    if (!payment.xumm_payload_uuid) return { state: 'pending' };
    const p = await xaman.getPayload(payment.xumm_payload_uuid);
    if (!p.signed) {
      if (p.cancelled || p.expired) return { state: 'failed', terminal: true, reason: p.cancelled ? 'rejected in wallet' : 'expired' };
      return { state: 'pending' };
    }
    if (!p.txid) return { state: 'pending' };
    const chain = await xrpl.verifyPayment({
      txHash: p.txid, currency: payment.currency, expectedMinor: payment.amount_minor, destination: platformAddress(), destinationTag: payment.xrp_dest_tag,
    });
    if (chain.state === 'success') return { state: 'success', evidence: { xrpTxHash: p.txid, xrpSenderAddress: chain.sender ?? p.account } };
    if (chain.state === 'failed') {
      const moneyMovedButWrong = ['underpaid', 'wrong destination', 'wrong destination tag', 'not an XRP payment', 'not an RLUSD payment', 'wrong currency or issuer'].includes(chain.reason);
      return moneyMovedButWrong ? { state: 'failed', terminal: false, review: true, reason: chain.reason } : { state: 'failed', terminal: true, reason: chain.reason };
    }
    return { state: 'pending' };
  }
  throw new AppError(501, 'Unsupported payment provider', 'NOT_IMPLEMENTED');
}

/** Idempotent: safe to call from polling, webhooks and the expiry job at the same time. */
export async function finalizeSuccess(orderId, payment, evidence) {
  let outcome = 'paid';
  const buyerAndSellers = await withTransaction(async (conn) => {
    const order = await orderRepository.lockOrder(orderId, conn);
    if (order.status === 'paid') { outcome = 'already_paid'; return null; }

    const marked = await paymentRepository.markSucceeded(payment.id, evidence, conn);
    if (!marked) { outcome = 'already_paid'; return null; }

    if (order.status !== 'pending_payment') {
      // Money arrived after we released the stock. Record it and leave it for a manual refund.
      outcome = 'late';
      logger.error('LATE PAYMENT received for closed order, needs manual refund', { orderId, paymentId: payment.id, status: order.status });
      await audit({ action: 'payment.late', entityType: 'order', entityId: orderId, meta: { paymentId: payment.id } }, conn);
      return { buyerId: order.buyer_id, sellers: [] };
    }

    await orderRepository.markOrderPaid(orderId, conn);
    const sellerOrders = await orderRepository.sellerOrdersOf(orderId, conn);
    for (const so of sellerOrders) {
      await orderRepository.setSellerOrderStatus(so.id, 'paid', conn);
      // Seller's share is held in escrow; the platform fee is tracked alongside it.
      await ledgerRepository.insert({ userId: so.seller_id, sellerOrderId: so.id, currency: so.settle_currency, amountMinor: so.seller_net_minor, kind: 'escrow_hold', status: 'pending' }, conn);
      await ledgerRepository.insert({ userId: null, sellerOrderId: so.id, currency: so.settle_currency, amountMinor: so.fee_minor, kind: 'platform_fee', status: 'pending' }, conn);
    }
    const [items] = await conn.query(
      'SELECT DISTINCT oi.product_id FROM order_items oi JOIN seller_orders so ON so.id = oi.seller_order_id WHERE so.order_id = ?', [orderId],
    );
    await cartRepository.deleteProductsForUser(order.buyer_id, items.map((i) => i.product_id), conn);
    if (evidence.xrpSenderAddress) await walletRepository.upsert(order.buyer_id, evidence.xrpSenderAddress, conn);
    await audit({ action: 'payment.succeeded', entityType: 'order', entityId: orderId, meta: { provider: payment.provider } }, conn);
    return { buyerId: order.buyer_id, sellers: sellerOrders };
  });

  if (buyerAndSellers) {
    if (outcome === 'late') {
      await notify(buyerAndSellers.buyerId, 'payment_late', 'Payment received after your order expired', 'We will refund it. Contact support if you do not see it.', { orderId });
    } else {
      await notify(buyerAndSellers.buyerId, 'payment_received', 'Payment received', 'Your order is confirmed.', { orderId });
      for (const so of buyerAndSellers.sellers) {
        await notify(so.seller_id, 'new_order', 'You have a new order', 'Prepare the item for delivery.', { sellerOrderId: so.id });
      }
    }
  }
  return outcome;
}

async function settle(order, payment) {
  if (order.status === 'paid') return { status: 'paid' };
  if (order.status !== 'pending_payment') return { status: order.status };

  const r = await checkProvider(payment);
  if (r.state === 'success') {
    try {
      await finalizeSuccess(order.id, payment, r.evidence);
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw AppError.conflict('This transaction was already used for another order', 'TX_ALREADY_USED');
      throw err;
    }
    return { status: 'paid' };
  }
  if (r.state === 'failed') {
    if (r.terminal) { await cancelOrder(order.id, 'cancelled'); return { status: 'cancelled' }; }
    // Money reached the provider/ledger but does not match the order. Never finalise silently; surface it to admins.
    logger.error('Payment problem needs attention', { orderId: order.id, paymentId: payment.id, reason: r.reason });
    await audit({ action: 'payment.problem', entityType: 'order', entityId: order.id, meta: { paymentId: payment.id, reason: r.reason } });
    return { status: 'pending_payment', issue: 'payment_mismatch' };
  }
  return { status: 'pending_payment' };
}

/** Buyer polls this after returning from Paystack / Xaman. */
export async function verifyForBuyer(user, orderId) {
  const order = await orderRepository.getOrder(orderId);
  if (!order || order.buyer_id !== user.id) throw AppError.notFound('Order not found');
  const payment = await paymentRepository.findLatestByOrder(orderId);
  if (!payment) throw AppError.notFound('No payment for this order');
  return { orderId, ...(await settle(order, payment)) };
}

export async function handlePaystackWebhook(rawBody, signature, event) {
  if (!paystack.verifyWebhookSignature(rawBody, signature)) throw AppError.unauthorized('Invalid signature', 'INVALID_SIGNATURE');
  if (event?.event !== 'charge.success') return;
  const payment = await paymentRepository.findByRef('paystack', event.data?.reference);
  if (!payment) return; // not ours; acknowledge so Paystack stops retrying
  const order = await orderRepository.getOrder(payment.order_id);
  await settle(order, payment); // re-verifies with Paystack instead of trusting the webhook body
}

/** Runs on a timer. Last chance to catch a payment that landed, then release the reserved stock. */
export async function expireStale() {
  for (const id of await orderRepository.expiredPendingOrderIds()) {
    try {
      const order = await orderRepository.getOrder(id);
      const payment = await paymentRepository.findLatestByOrder(id);
      const { status } = payment ? await settle(order, payment) : { status: 'pending_payment' };
      if (status === 'pending_payment') {
        await cancelOrder(id, 'expired');
        logger.info('Order expired', { orderId: id });
      }
    } catch (err) {
      logger.error('Expiry check failed', { orderId: id, error: err.message });
    }
  }
}

// ---------------------------------------------------------------- Xaman "connect wallet"
export async function startWalletConnect(user) {
  const p = await xaman.createSignInPayload({ identifier: `connect:${user.id}`, returnUrl: `${env.CLIENT_URL}/settings/wallet` });
  return { payloadUuid: p.uuid, deeplink: p.deeplink, qrPng: p.qrPng };
}

export async function resolveWalletConnect(user, uuid) {
  const p = await xaman.getPayload(uuid);
  if (p.identifier !== `connect:${user.id}`) throw AppError.notFound('Connection request not found');
  if (!p.signed || !p.account) return { status: p.cancelled || p.expired ? 'failed' : 'pending', wallets: await walletRepository.list(user.id) };
  await walletRepository.upsert(user.id, p.account);
  return { status: 'connected', wallets: await walletRepository.list(user.id) };
}

export const listWallets = (user) => walletRepository.list(user.id);
export const removeWallet = (user, id) => walletRepository.remove(user.id, id);
