import { AppError } from '../utils/AppError.js';
import { offsetOf, pageMeta } from '../validators/common.js';
import * as reviewRepository from '../repositories/reviewRepository.js';

export async function create(user, productId, { sellerOrderId, rating, body }) {
  const order = await reviewRepository.reviewableOrder(sellerOrderId, user.id, productId);
  if (!order) throw AppError.forbidden('You can only review products from your own delivered orders', 'NOT_REVIEWABLE');
  try {
    const id = await reviewRepository.create({ sellerOrderId, productId, reviewerId: user.id, sellerId: order.seller_id, rating, body });
    return { id };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw AppError.conflict('You already reviewed this product for this order', 'ALREADY_REVIEWED');
    throw err;
  }
}

export async function list(productId, q) {
  const { rows, summary } = await reviewRepository.listForProduct(productId, { limit: q.limit, offset: offsetOf(q) });
  return { reviews: rows, summary, page: pageMeta(q, summary.count) };
}
