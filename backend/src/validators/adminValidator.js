import { z } from 'zod';
import { paginationQuery } from './common.js';

export const createUniversitySchema = z.object({
  countryCode: z.string().trim().toUpperCase().length(2),
  name: z.string().trim().min(3).max(200),
  shortName: z.string().trim().max(30).optional(),
  city: z.string().trim().max(100).optional(),
});
export const setUniversityActiveSchema = z.object({ active: z.boolean() });
export const createPickupPointSchema = z.object({
  universityId: z.number().int().positive(),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(300).optional(),
});
export const adminUsersQuery = paginationQuery.extend({ q: z.string().trim().max(100).optional() });
export const setUserStatusSchema = z.object({ status: z.enum(['active', 'suspended']) });
export const adminFlagsQuery = paginationQuery.extend({ all: z.enum(['true', 'false']).optional() });
export const moderateProductSchema = z.object({ status: z.enum(['active', 'removed']) });
