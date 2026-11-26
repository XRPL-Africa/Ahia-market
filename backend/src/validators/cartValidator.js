import { z } from 'zod';

const qty = z.number().int().min(1).max(100);
export const addToCartSchema = z.object({ productId: z.number().int().positive(), quantity: qty.default(1) });
export const setQuantitySchema = z.object({ quantity: qty });
