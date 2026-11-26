import { z } from 'zod';
import { paginationQuery } from './common.js';

export const startConversationSchema = z.object({
  productId: z.number().int().positive(),
  buyerId: z.number().int().positive().optional(), // only when the SELLER starts the chat
  message: z.string().trim().min(1).max(2000).optional(),
});
export const sendMessageSchema = z.object({ body: z.string().trim().min(1, 'Message cannot be empty').max(2000) });
export const messagesQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export const conversationsQuery = paginationQuery;
