import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { withTransaction } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { feeFor, fiatMinorToMicro, microToDecimalString } from '../utils/money.js';
import { generateOrderNumber } from '../utils/orderNumber.js';
import { offsetOf, pageMeta } from '../validators/common.js';
import * as orderRepository from '../repositories/orderRepository.js';
import * as paymentRepository from '../repositories/paymentRepository.js';
import * as productRepository from '../repositories/productRepository.js';
import * as cartRepository from '../repositories/cartRepository.js';
import * as pickupRepository from '../repositories/pickupRepository.js';
import * as paystack from '../providers/paystack.js';
import * as xaman from '../providers/xaman.js';
import { RLUSD_CURRENCY_HEX } from '../providers/xrpl.js';
import * as rates from '../providers/rates.js';
import { getSettings } from './settingsService.js';
import { notify } from './notificationService.js';
import { audit } from './auditService.js';

// ------------------------------------------------------------------ cancel / expire
async function cancelInTxn(orderId, reason, conn) {
  const order = await orderRepository.lockOrder(orderId, conn);
  if (!order || order.status !== 'pending_payment') return false;
  for (const it of await orderRepository.itemsOfOrder(orderId, conn)) {
    await productRepository.restoreStock(it.product_id, it.quantity, conn);
  }
  await orderRepository.setOrderStatus(orderId, reason === 'expired' ? 'expired' : 'cancelled', conn);
  await orderRepository.setSellerOrdersStatusByOrder(orderId, 'cancelled', conn);
  const pay = await paymentRepository.findLatestByOrder(orderId, conn);
  if (pay && ['initiated', 'pending'].includes(pay.status)) {
    await paymentRepository.setStatus(pay.id, reason === 'expired' ? 'expired' : 'failed', conn);
  }
  return true;
}

export const cancelOrder = (orderId, reason) => withTransaction((conn) => cancelInTxn(orderId, reason, conn));

// ------------------------------------------------------------------ checkout
export async function checkout(user, { paymentMethod, pickupPointId }) {
  const settings = await getSettings();

  if (paymentMethod === 'fiat' && user.currency !== 'NGN') {
    throw new AppError(400, 'Card payments in CAD are not available yet. Pay with RLUSD instead.', 'PAYMENT_METHOD_UNAVAILABLE');
  }
  if (pickupPointId && !(await pickupRepository.findForUniversity(pickupPointId, user.university_id))) {
    throw AppError.badRequest('Pickup point not found at your university', 'INVALID_PICKUP_POINT');
  }

  let rate = null;
  if (paymentMethod === 'rlusd') {
    if (!env.XRP_PLATFORM_ADDRESS && !env.PAYMENTS_MOCK) throw new AppError(503, 'RLUSD payments are not configured', 'PAYMENTS_UNAVAILABLE');
    rate = await rates.getFiatPerRlusd(user.currency);
  }

  const created = await withTransaction(async (conn) => {
    // A buyer has one open checkout at a time: release the stock held by any earlier unpaid attempt.
    await orderRepository.lockBuyer(user.id, conn);
    for (const id of await orderRepository.pendingOrderIdsOfBuyer(user.id, conn)) await cancelInTxn(id, 'superseded', conn);

    const cartId = await cartRepository.ensureCart(user.id, conn);
    const items = await cartRepository.listItems(cartId, conn);
    if (!items.length) throw AppError.badRequest('Your cart is empty', 'CART_EMPTY');

    // Lock product rows so two buyers can't both take the last unit.
    const locked = await productRepository.lockByIds(items.map((i) => i.product_id), conn);
    const byId = new Map(locked.map((p) => [p.id, p]));

    const bySeller = new Map();
    for (const it of items) {
      const p = byId.get(it.product_id);
      if (!p || p.status !== 'active' || p.university_id !== user.university_id) {
        throw new AppError(409, `"${it.title}" is no longer available`, 'ITEM_UNAVAILABLE');
      }
      if (p.seller_id === user.id) throw AppError.badRequest('You cannot buy your own product', 'OWN_PRODUCT');
      if (p.stock < it.quantity) throw new AppError(409, `Only ${p.stock} left of "${p.title}"`, 'INSUFFICIENT_STOCK');
      if (!bySeller.has(p.seller_id)) bySeller.set(p.seller_id, []);
      bySeller.get(p.seller_id).push({ product: p, quantity: it.quantity });
    }

    for (const it of [...items].sort((a, b) => a.product_id - b.product_id)) {
      const p = byId.get(it.product_id);
      const left = p.stock - it.quantity;
      await productRepository.setStock(p.id, left, left === 0 ? 'sold_out' : p.status, conn);
    }

    const paymentCurrency = paymentMethod === 'rlusd' ? 'RLUSD' : user.currency;
    const blocks = [...bySeller.entries()].map(([sellerId, lines]) => {
      const subtotalMinor = lines.reduce((s, l) => s + l.product.price_minor * l.quantity, 0);
      // Seller is paid in whatever the buyer paid in; RLUSD is quoted per seller (micro-RLUSD) so the totals always add up exactly.
      const settleGross = paymentMethod === 'rlusd' ? fiatMinorToMicro(subtotalMinor, rate) : subtotalMinor;
      const fee = feeFor(settleGross, settings.platform_fee_bps);
      return { sellerId, lines, subtotalMinor, settleGross, fee, net: settleGross - fee };
    });
    const subtotalMinor = blocks.reduce((s, b) => s + b.subtotalMinor, 0);
    const totalPaid = blocks.reduce((s, b) => s + b.settleGross, 0);

    const orderNumber = generateOrderNumber();
    const orderId = await orderRepository.createOrder({
      orderNumber, buyerId: user.id, universityId: user.university_id, priceCurrency: user.currency,
      paymentCurrency, paymentMethod: paymentMethod === 'rlusd' ? 'rlusd' : 'paystack',
      subtotalMinor, totalPaidMinor: totalPaid, fxRate: rate,
    }, conn);

    for (const b of blocks) {
      const soId = await orderRepository.createSellerOrder({
        orderId, sellerId: b.sellerId, buyerId: user.id, subtotalMinor: b.subtotalMinor, settleCurrency: paymentCurrency,
        settleGrossMinor: b.settleGross, feeBps: settings.platform_fee_bps, feeMinor: b.fee, sellerNetMinor: b.net, pickupPointId,
      }, conn);
      for (const l of b.lines) {
        await orderRepository.createItem({
          sellerOrderId: soId, productId: l.product.id, title: l.product.title,
          image: await productRepository.firstImage(l.product.id, conn), unitPriceMinor: l.product.price_minor, quantity: l.quantity,
        }, conn);
      }
    }

    const ttlMs = (paymentMethod === 'rlusd' ? settings.rlusd_quote_ttl_seconds * 1000 : settings.order_expiry_minutes * 60_000);
    const reference = `ahia_${orderNumber}_${crypto.randomBytes(3).toString('hex')}`;
    const expiresAt = new Date(Date.now() + ttlMs);
    const paymentId = await paymentRepository.create({
      orderId, provider: paymentMethod === 'rlusd' ? 'xaman_xrpl' : 'paystack', providerRef: reference, currency: paymentCurrency,
      amountMinor: totalPaid, quoteRate: rate, quoteExpiresAt: expiresAt, xrpDestTag: paymentMethod === 'rlusd' ? orderId : null,
    }, conn);

    return { orderId, orderNumber, paymentId, reference, totalPaid, paymentCurrency, expiresAt, ttlSeconds: Math.round(ttlMs / 1000) };
  });

  // Provider session is created after the DB commit; if it fails, undo the reservation.
  try {
    let payment;
    if (paymentMethod === 'rlusd') {
      const destination = env.XRP_PLATFORM_ADDRESS ?? 'rMockPlatformAddress11111111111111';
      const amountRlusd = microToDecimalString(created.totalPaid);
      const payload = await xaman.createPaymentPayload({
        destination, destinationTag: created.orderId, identifier: created.reference,
        // An issued token is an object, not a drops string. The issuer is part of the amount, so the buyer cannot pay in a look-alike token.
        amount: { currency: RLUSD_CURRENCY_HEX, issuer: env.RLUSD_ISSUER, value: amountRlusd },
        expireSeconds: created.ttlSeconds, returnUrl: `${env.CLIENT_URL}/orders/${created.orderId}`,
      });
      await paymentRepository.setPending(created.paymentId, { xummPayloadUuid: payload.uuid });
      payment = {
        provider: 'xaman_xrpl', reference: created.reference, currency: 'RLUSD', issuer: env.RLUSD_ISSUER,
        amountMinor: created.totalPaid, amountRlusd, destination, destinationTag: created.orderId, expiresAt: created.expiresAt,
        xaman: { payloadUuid: payload.uuid, deeplink: payload.deeplink, qrPng: payload.qrPng },
      };
    } else {
      const init = await paystack.initialize({
        email: user.email, amountMinor: created.totalPaid, reference: created.reference,
        callbackUrl: `${env.CLIENT_URL}/orders/${created.orderId}/payment-result`,
        metadata: { orderId: created.orderId, orderNumber: created.orderNumber },
      });
      await paymentRepository.setPending(created.paymentId);
      payment = { provider: 'paystack', reference: created.reference, amountMinor: created.totalPaid, currency: user.currency, authorizationUrl: init.authorizationUrl, expiresAt: created.expiresAt };
    }
    return { order: await getBuyerOrder(user.id, created.orderId), payment };
  } catch (err) {
    await cancelOrder(created.orderId, 'provider_error').catch(() => {});
    throw err;
  }
}

// ------------------------------------------------------------------ buyer views
const stripFees = ({ fee_bps, fee_minor, seller_net_minor, ...rest }) => rest;

export async function getBuyerOrder(userId, orderId) {
  const o = await orderRepository.getOrderDetail(orderId);
  if (!o || o.buyer_id !== userId) throw AppError.notFound('Order not found');
  const pay = await paymentRepository.findLatestByOrder(orderId);
  return {
    ...o,
    sellerOrders: o.sellerOrders.map(stripFees),
    payment: pay && {
      provider: pay.provider, status: pay.status, reference: pay.provider_ref, expiresAt: pay.quote_expires_at,
      destinationTag: pay.xrp_dest_tag, txHash: pay.xrp_tx_hash,
    },
  };
}

export async function listBuyerOrders(user, q) {
  const { rows, total } = await orderRepository.listBuyerOrders(user.id, { limit: q.limit, offset: offsetOf(q) });
  return { orders: rows, page: pageMeta(q, total) };
}

export async function cancelBuyerOrder(user, orderId) {
  const order = await orderRepository.getOrder(orderId);
  if (!order || order.buyer_id !== user.id) throw AppError.notFound('Order not found');
  const cancelled = await cancelOrder(orderId, 'cancelled');
  if (!cancelled) throw AppError.conflict('Only unpaid orders can be cancelled', 'INVALID_STATE');
}

export async function getSellerOrderForBuyer(user, id) {
  const so = await orderRepository.getSellerOrderDetail(id);
  if (!so || so.buyer_id !== user.id) throw AppError.notFound('Order not found');
  return stripFees(so);
}

// ------------------------------------------------------------------ seller side
export async function listSellerOrders(user, q) {
  const { rows, total } = await orderRepository.listSellerOrders(user.id, {
    statuses: q.status ? [q.status] : null, awaitingConfirmation: q.awaitingConfirmation === 'true',
    limit: q.limit, offset: offsetOf(q),
  });
  return { orders: rows, page: pageMeta(q, total) };
}

async function ownedSellerOrder(user, id) {
  const so = await orderRepository.getSellerOrderRow(id);
  if (!so || so.seller_id !== user.id) throw AppError.notFound('Order not found');
  return so;
}

export async function getSellerOrderForSeller(user, id) {
  await ownedSellerOrder(user, id);
  return orderRepository.getSellerOrderDetail(id);
}

const invalid = (msg) => AppError.conflict(msg, 'INVALID_STATE');

export async function markShipped(user, id) {
  const so = await ownedSellerOrder(user, id);
  if (!(await orderRepository.markShipped(id))) throw invalid('Only paid orders can be marked as shipped');
  await notify(so.buyer_id, 'order_shipped', 'Your order is on its way', null, { sellerOrderId: id });
  return orderRepository.getSellerOrderDetail(id);
}

export async function markDelivered(user, id) {
  const so = await ownedSellerOrder(user, id);
  const settings = await getSettings();
  // If the buyer never confirms, the seller is paid automatically after auto_confirm_days (default 7).
  if (!(await orderRepository.markDelivered(id, settings.auto_confirm_days))) throw invalid('Only paid or shipped orders can be marked as delivered');
  await notify(so.buyer_id, 'order_delivered', 'Order delivered', 'Please confirm receipt. If you have a problem, request a refund before the window closes.', { sellerOrderId: id });
  return orderRepository.getSellerOrderDetail(id);
}

export async function confirmReceipt(user, id) {
  const so = await orderRepository.getSellerOrderRow(id);
  if (!so || so.buyer_id !== user.id) throw AppError.notFound('Order not found');
  const settings = await getSettings();
  if (!(await orderRepository.confirmReceipt(id, settings.refund_window_days))) {
    throw invalid('Receipt can only be confirmed once, after the seller marks the order delivered');
  }
  await notify(so.seller_id, 'receipt_confirmed', 'Buyer confirmed receipt', `Your payout is released after the ${settings.refund_window_days}-day refund window.`, { sellerOrderId: id });
  await audit({ actorId: user.id, action: 'order.confirm_receipt', entityType: 'seller_order', entityId: id });
  return getSellerOrderForBuyer(user, id);
}
