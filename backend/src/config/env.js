import 'dotenv/config';
import { z } from 'zod';

const bool = (def) => z.enum(['true', 'false']).default(def).transform((v) => v === 'true');
// Empty strings in .env count as "not set".
const opt = (s) => z.preprocess((v) => (v === '' ? undefined : v), s.optional());

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    CLIENT_URL: z.string().url().default('http://localhost:3000'),
    PUBLIC_API_URL: opt(z.string().url()), // used to build public file URLs

    DB_HOST: z.string().default('127.0.0.1'),
    DB_PORT: z.coerce.number().int().positive().default(3306),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().default(''),
    DB_NAME: z.string().min(1),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    ACCESS_TOKEN_TTL: z.string().default('15m'),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),

    // 32 bytes as 64 hex chars. Encrypts KYC ID numbers and bank account numbers.
    DATA_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'DATA_ENCRYPTION_KEY must be 64 hex characters (32 bytes)'),
    UPLOAD_DIR: z.string().default('uploads'),

    JOBS_ENABLED: bool('true'),

    // Payments
    PAYMENTS_MOCK: bool('false'), // fake providers for local testing, refused in production
    PAYSTACK_SECRET_KEY: opt(z.string()),
    XUMM_API_KEY: opt(z.string()),
    XUMM_API_SECRET: opt(z.string()),
    // The platform's XRPL address. It must hold a trust line to the RLUSD issuer, or RLUSD payments to it fail (tecNO_LINE).
    XRP_PLATFORM_ADDRESS: opt(z.string().regex(/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/, 'Invalid XRPL address')),
    XRPL_RPC_URL: z.string().url().default('https://xrplcluster.com'),
    // Ripple's RLUSD issuer. Default = mainnet. Testnet issuer: rQhWct2fv4Vc4KRjRgMrxa8xPN9Zx9iLKV
    RLUSD_ISSUER: z.string().regex(/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/, 'Invalid XRPL address').default('rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De'),
    RLUSD_RATE_NGN: opt(z.coerce.number().positive()), // optional fixed rate (NGN per 1 RLUSD), mainly for testing
    RLUSD_RATE_CAD: opt(z.coerce.number().positive()),

    // Email (Resend). Required in production; in development without a key, links are printed to the log instead.
    RESEND_API_KEY: opt(z.string().min(10)),
    MAIL_FROM: opt(z.string().min(5)), // e.g. "Ahia <no-reply@mail.yourdomain.com>" (domain must be verified in Resend)
    MAIL_REPLY_TO: opt(z.string().email()),
    RESEND_API_URL: z.string().url().default('https://api.resend.com'),

    LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),
  })
  .superRefine((v, ctx) => {
    if (v.NODE_ENV === 'production' && v.PAYMENTS_MOCK) {
      ctx.addIssue({ code: 'custom', path: ['PAYMENTS_MOCK'], message: 'PAYMENTS_MOCK must be false in production' });
    }
    if (v.NODE_ENV === 'production') {
      if (!v.RESEND_API_KEY) ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'RESEND_API_KEY is required in production (verification and reset emails depend on it)' });
      if (!v.MAIL_FROM) ctx.addIssue({ code: 'custom', path: ['MAIL_FROM'], message: 'MAIL_FROM is required in production, e.g. "Ahia <no-reply@mail.yourdomain.com>"' });
    }
    if (v.RESEND_API_KEY && !v.MAIL_FROM) {
      ctx.addIssue({ code: 'custom', path: ['MAIL_FROM'], message: 'MAIL_FROM is required when RESEND_API_KEY is set' });
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  console.error(JSON.stringify(parsed.error.flatten().fieldErrors, null, 2));
  process.exit(1);
}

export const env = { ...parsed.data, PUBLIC_API_URL: parsed.data.PUBLIC_API_URL ?? `http://localhost:${parsed.data.PORT}` };
export const isProd = env.NODE_ENV === 'production';
