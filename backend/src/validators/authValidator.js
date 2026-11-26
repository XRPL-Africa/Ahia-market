import { z } from 'zod';

const email = z.string().trim().toLowerCase().email('Enter a valid email').max(255);

// bcrypt only uses the first 72 bytes, so cap there.
const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

const name = (label) => z.string().trim().min(1, `${label} is required`).max(80);

const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+?[0-9]{7,15}$/, 'Enter a valid phone number'))
  .optional()
  .or(z.literal('').transform(() => undefined));

export const registerSchema = z.object({
  email,
  password,
  firstName: name('First name'),
  lastName: name('Last name'),
  phone,
  universityId: z.coerce.number().int().positive('Select your university'),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Password is required').max(128),
});

export const verifyEmailSchema = z.object({ token: z.string().min(10).max(200) });
export const forgotPasswordSchema = z.object({ email });
export const resetPasswordSchema = z.object({ token: z.string().min(10).max(200), password });

export const passwordSchema = password;
