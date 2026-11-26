import * as ledgerRepository from '../repositories/ledgerRepository.js';
import * as orderRepository from '../repositories/orderRepository.js';

/**
 * Pending payout is bucketed by currency, so RLUSD sales show as pending RLUSD (micro-units)
 * and naira / dollar sales as pending NGN (kobo) / CAD (cents).
 */
export async function summary(user) {
  const rows = await ledgerRepository.balances(user.id);
  const balances = {};
  for (const r of rows) {
    const b = (balances[r.currency] ??= { pending: 0, available: 0, withdrawn: 0 });
    if (r.status === 'pending') b.pending += r.total;
    else if (r.status === 'available') b.available += r.total;
    else if (r.status === 'paid_out') b.withdrawn += r.total;
  }

  // "Pending sales": paid orders where the buyer has not confirmed receipt yet.
  const { rows: awaiting, total } = await orderRepository.listSellerOrders(user.id, { awaitingConfirmation: true, limit: 50, offset: 0 });
  const pendingSalesByCurrency = {};
  for (const o of awaiting) {
    if (['paid', 'shipped', 'delivered', 'refund_requested'].includes(o.status)) {
      pendingSalesByCurrency[o.settle_currency] = (pendingSalesByCurrency[o.settle_currency] ?? 0) + Number(o.seller_net_minor);
    }
  }
  return {
    balances,
    pendingPayout: Object.fromEntries(Object.entries(balances).map(([c, b]) => [c, b.pending])),
    availableToWithdraw: Object.fromEntries(Object.entries(balances).map(([c, b]) => [c, b.available])),
    pendingSales: { count: total, totalsByCurrency: pendingSalesByCurrency, orders: awaiting },
  };
}
