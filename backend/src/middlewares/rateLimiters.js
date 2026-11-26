import rateLimit from 'express-rate-limit';

const tooMany = (message) => ({
  success: false,
  error: { code: 'RATE_LIMITED', message },
});

export const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: tooMany('Too many requests, slow down'),
});

// Login, register, password reset, etc.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: tooMany('Too many attempts, try again in a few minutes'),
});

export const messageLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: tooMany('You are sending messages too quickly'),
});
