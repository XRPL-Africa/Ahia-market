import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../services/tokenService.js';
import * as userRepository from '../repositories/userRepository.js';

async function resolveUser(req) {
  const header = req.headers.authorization;
  if (!header) return null;
  if (!header.startsWith('Bearer ')) throw AppError.unauthorized('Malformed Authorization header', 'TOKEN_INVALID');

  const payload = verifyAccessToken(header.slice(7)); // throws AppError on bad/expired
  const user = await userRepository.findAuthContextById(payload.sub);
  if (!user || user.status !== 'active') throw AppError.unauthorized('Account unavailable', 'ACCOUNT_UNAVAILABLE');
  return user;
}

// Route requires a logged-in user.
export const authenticate = asyncHandler(async (req, _res, next) => {
  const user = await resolveUser(req);
  if (!user) throw AppError.unauthorized();
  req.user = user;
  next();
});

// Route works for guests and logged-in users (e.g. product feed: guests see all
// universities, logged-in users only see their own). req.user is null for guests.
// A present-but-expired token still returns 401 so the client knows to refresh.
export const optionalAuth = asyncHandler(async (req, _res, next) => {
  req.user = await resolveUser(req);
  next();
});

export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(AppError.unauthorized());
  if (!roles.includes(req.user.role)) return next(AppError.forbidden('Insufficient permissions'));
  next();
};

export const requireVerifiedEmail = (req, _res, next) => {
  if (!req.user?.email_verified_at) {
    return next(AppError.forbidden('Verify your email first', 'EMAIL_NOT_VERIFIED'));
  }
  next();
};

// Gate for selling: ID must be approved.
export const requireKyc = (req, _res, next) => {
  if (req.user?.kyc_status !== 'approved') {
    return next(AppError.forbidden('Complete ID verification (KYC) before selling', 'KYC_REQUIRED'));
  }
  next();
};
