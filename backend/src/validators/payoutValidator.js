import { z } from 'zod';
import { paginationQuery } from './common.js';

export const createPayoutAccountSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('bank'),
    bankName: z.string().trim().min(2).max(120),
    bankCode: z.string().trim().max(20).optional(),
    accountNumber: z.string().trim().regex(/^[0-9]{6,20}$/, 'Account number must be 6 to 20 digits'),
    accountName: z.string().trim().min(2).max(150),
  }),
  z.object({
    type: z.literal('xrp'),
    address: z.string().trim().regex(/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/, 'Enter a valid XRPL (r...) address'),
    // Which balance this address receives. RLUSD needs an RLUSD trust line on the address; XRP is for balances from older XRP orders.
    currency: z.enum(['RLUSD', 'XRP']).default('RLUSD'),
    destinationTag: z.number().int().min(0).max(4294967295).optional(),
  }),
]);

export const requestPayoutSchema = z.object({ payoutAccountId: z.number().int().positive() });
export const adminPayoutsQuery = paginationQuery.extend({ status: z.enum(['requested', 'processing', 'paid', 'failed']).default('requested') });
export const markPayoutPaidSchema = z.object({ providerRef: z.string().trim().max(150).optional(), xrpTxHash: z.string().trim().max(100).optional() });
export const failPayoutSchema = z.object({ reason: z.string().trim().min(3).max(300) });
