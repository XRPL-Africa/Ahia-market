import { z } from 'zod';
import { paginationQuery } from './common.js';

const price = z
  .number({ invalid_type_error: 'Price must be a number' })
  .positive()
  .max(1_000_000_000)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Price can have at most 2 decimal places');

const fields = {
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(5000).optional(),
  price,
  categoryId: z.number().int().positive(),
  condition: z.enum(['new', 'like_new', 'used', 'refurbished']),
  stock: z.number().int().min(0).max(10000),
};

export const createProductSchema = z.object({
  ...fields,
  condition: fields.condition.default('used'),
  stock: fields.stock.min(1).default(1),
});

export const updateProductSchema = z
  .object({ ...fields, status: z.enum(['draft', 'active', 'removed']) })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Provide at least one field to update');

export const searchProductsQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  category: z.coerce.number().int().positive().optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  condition: z.enum(['new', 'like_new', 'used', 'refurbished']).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc']).default('newest'),
  university: z.coerce.number().int().positive().optional(), // guests only; ignored when logged in
});

export const myProductsQuery = paginationQuery.extend({
  status: z.enum(['draft', 'active', 'sold_out', 'removed']).optional(),
});
