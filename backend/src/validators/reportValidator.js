import { z } from 'zod';
import { paginationQuery } from './common.js';

export const createReportSchema = z.object({
  targetType: z.enum(['product', 'user', 'message']),
  targetId: z.number().int().positive(),
  reason: z.string().trim().min(3).max(100),
  details: z.string().trim().max(1000).optional(),
});
export const adminReportsQuery = paginationQuery.extend({ status: z.enum(['open', 'reviewed', 'dismissed']).default('open') });
export const updateReportSchema = z.object({ status: z.enum(['reviewed', 'dismissed']) });
