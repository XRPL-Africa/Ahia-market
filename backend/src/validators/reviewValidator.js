import { z } from 'zod';
import { paginationQuery } from './common.js';

export const createReviewSchema = z.object({
  sellerOrderId: z.number().int().positive(),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().max(1000).optional(),
});
export const reviewsQuery = paginationQuery;
