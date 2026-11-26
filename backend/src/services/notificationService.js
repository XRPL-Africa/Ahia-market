import { logger } from '../config/logger.js';
import * as repo from '../repositories/notificationRepository.js';

// Fire-and-forget by default; pass a conn to make it part of a transaction.
export async function notify(userId, type, title, body, data, conn) {
  try {
    await repo.create({ userId, type, title, body, data }, conn);
  } catch (err) {
    logger.error('Notification failed', { error: err.message, userId, type });
  }
}

export const listFor = (userId, opts) => repo.list(userId, opts);
export const unreadCount = (userId) => repo.unreadCount(userId);
export const markRead = (userId, ids) => repo.markRead(userId, ids);
