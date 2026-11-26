import { z } from 'zod';

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  parentId: z.number().int().positive().nullable().optional(),
  icon: z.string().trim().max(100).optional(),
  position: z.number().int().min(0).max(1000).optional(),
});
export const updateCategorySchema = createCategorySchema.partial().refine((o) => Object.keys(o).length > 0, 'Nothing to update');
