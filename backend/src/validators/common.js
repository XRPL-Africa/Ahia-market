import { z } from 'zod';

export const idParam = (name = 'id') => z.object({ [name]: z.coerce.number().int().positive() });

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const pageMeta = ({ page, limit }, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });
export const offsetOf = ({ page, limit }) => (page - 1) * limit;
