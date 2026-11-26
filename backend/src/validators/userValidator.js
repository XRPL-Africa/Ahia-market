import { z } from 'zod';
import { passwordSchema } from './authValidator.js';

export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    displayName: z.string().trim().min(1).max(100),
    bio: z.string().trim().max(500).nullable(),
    campusLocation: z.string().trim().max(150).nullable(),
    phone: z
      .string().trim()
      .transform((v) => v.replace(/[\s()-]/g, ''))
      .pipe(z.string().regex(/^\+?[0-9]{7,15}$/, 'Enter a valid phone number'))
      .nullable(),
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Provide at least one field to update');

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});
