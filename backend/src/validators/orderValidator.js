import { z } from 'zod';
import { paginationQuery } from './common.js';

export const checkoutSchema = z.object({
  // 'fiat' pays in the buyer's campus currency (NGN via Paystack); 'rlusd' pays RLUSD from a Xaman wallet
  paymentMethod: z.enum(['fiat', 'rlusd']),
  pickupPointId: z.number().int().positive().optional(),
});

export const orderListQuery = paginationQuery;

export const sellerOrdersQuery = paginationQuery.extend({
  status: z.enum(['paid', 'shipped', 'delivered', 'refund_requested', 'completed', 'refunded']).optional(),
  awaitingConfirmation: z.enum(['true', 'false']).optional(), // "pending sales": buyer has not confirmed receipt
});
