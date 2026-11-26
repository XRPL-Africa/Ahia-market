import { AppError } from '../utils/AppError.js';
import { offsetOf } from '../validators/common.js';
import * as conversationRepository from '../repositories/conversationRepository.js';
import * as messageRepository from '../repositories/messageRepository.js';
import * as productRepository from '../repositories/productRepository.js';
import { getVisible } from './productService.js';

async function participantConversation(user, id) {
  const c = await conversationRepository.findById(id);
  if (!c || (c.buyer_id !== user.id && c.seller_id !== user.id)) throw AppError.notFound('Conversation not found');
  return c;
}

export async function start(user, { productId, buyerId, message }) {
  const product = await productRepository.findById(productId);
  if (!product) throw AppError.notFound('Product not found');

  let buyer; let seller;
  if (product.seller_id === user.id) {
    // Seller reaching out: only to someone who has ordered from them.
    if (!buyerId) throw AppError.badRequest('buyerId is required when you are the seller', 'BUYER_REQUIRED');
    if (!(await conversationRepository.hasOrderRelation(user.id, buyerId))) throw AppError.forbidden('You can only message buyers who have ordered from you', 'NO_ORDER_RELATION');
    buyer = buyerId; seller = user.id;
  } else {
    await getVisible(user, productId); // buyers can only reach products they are allowed to see (own university)
    buyer = user.id; seller = product.seller_id;
  }

  const id = await conversationRepository.findOrCreate(buyer, seller, productId);
  if (message) await send(user, id, message);
  return conversationRepository.findById(id);
}

export async function list(user, q) {
  return conversationRepository.listForUser(user.id, { limit: q.limit, offset: offsetOf(q) });
}

export async function messages(user, id, q) {
  await participantConversation(user, id);
  const rows = await messageRepository.list(id, { beforeId: q.before, limit: q.limit });
  await messageRepository.markRead(id, user.id); // opening the thread marks the other person's messages as read
  return rows;
}

export async function send(user, id, body) {
  const c = await participantConversation(user, id);
  const messageId = await messageRepository.create({ conversationId: c.id, senderId: user.id, body });
  await conversationRepository.touch(c.id);
  return messageRepository.findById(messageId);
}

export const unreadCount = (user) => conversationRepository.unreadTotal(user.id);
