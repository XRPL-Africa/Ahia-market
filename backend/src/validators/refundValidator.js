import { z } from 'zod';
import { paginationQuery } from './common.js';

export const requestRefundSchema = z.object({
  reason: z.enum(['not_received', 'not_as_described', 'damaged', 'other']),
  details: z.string().trim().max(1000).optional(),
});
export const resolveRefundSchema = z.object({ note: z.string().trim().max(500).optional() });
export const markRefundPaidSchema = z.object({ txHash: z.string().trim().max(100).optional() });
export const adminRefundsQuery = paginationQuery.extend({ status: z.enum(['open', 'approved', 'rejected', 'cancelled']).default('open') });
