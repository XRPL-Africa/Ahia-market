import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { withTransaction } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { generateOpaqueToken, hashToken } from '../utils/tokens.js';
import * as userRepository from '../repositories/userRepository.js';
import * as profileRepository from '../repositories/profileRepository.js';
import * as universityRepository from '../repositories/universityRepository.js';
import * as tokenRepository from '../repositories/tokenRepository.js';
import { signAccessToken } from './tokenService.js';
import * as mailService from './mailService.js';

const BCRYPT_ROUNDS = 12;
// Compared against when the email is unknown so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

const addHours = (h) => new Date(Date.now() + h * 3600 * 1000);
const addDays = (d) => new Date(Date.now() + d * 86400 * 1000);

async function issueSession(user, meta, conn) {
  const refresh = generateOpaqueToken();
  const refreshExpiresAt = addDays(env.REFRESH_TOKEN_TTL_DAYS);
  await tokenRepository.createRefreshToken(
    { userId: user.id, tokenHash: refresh.hash, expiresAt: refreshExpiresAt, userAgent: meta.userAgent, ip: meta.ip },
    conn,
  );
  return { accessToken: signAccessToken(user), refreshToken: refresh.token, refreshExpiresAt };
}

export async function register(input, meta) {
  const { email, password, firstName, lastName, phone, universityId } = input;

  if (await userRepository.existsByEmail(email)) {
    throw AppError.conflict('An account with this email already exists', 'EMAIL_TAKEN');
  }
  if (phone && (await userRepository.existsByPhone(phone))) {
    throw AppError.conflict('An account with this phone number already exists', 'PHONE_TAKEN');
  }

  // Country and base currency come from the university, never from the client.
  const university = await universityRepository.findActiveById(universityId);
  if (!university) throw AppError.badRequest('Selected university is not available', 'INVALID_UNIVERSITY');

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const verify = generateOpaqueToken(32);

  let userId;
  try {
    userId = await withTransaction(async (conn) => {
      const id = await userRepository.create({ email, phone, passwordHash, universityId }, conn);
      await profileRepository.create({ userId: id, firstName, lastName }, conn);
      await tokenRepository.createAuthToken(
        { userId: id, type: 'email_verify', tokenHash: verify.hash, expiresAt: addHours(24) },
        conn,
      );
      return id;
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw AppError.conflict('Email or phone already in use', 'ACCOUNT_EXISTS');
    throw err;
  }

  mailService.sendVerificationEmail(email, verify.token, { name: firstName }).catch(() => {}); // failure already logged; the user can use "resend"

  const user = await userRepository.findAuthContextById(userId);
  const session = await issueSession(user, meta);
  logger.info('User registered', { userId, universityId });
  return { user: await userRepository.findPublicById(userId), ...session };
}

export async function login({ email, password }, meta) {
  const record = await userRepository.findByEmailWithPassword(email);
  const ok = await bcrypt.compare(password, record?.password_hash ?? DUMMY_HASH);
  if (!record || !ok) throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  if (record.status !== 'active') throw AppError.forbidden('This account is suspended', 'ACCOUNT_SUSPENDED');

  const user = await userRepository.findAuthContextById(record.id);
  const session = await issueSession(user, meta);
  userRepository.touchLastLogin(user.id).catch(() => {});
  logger.info('User logged in', { userId: user.id });
  return { user: await userRepository.findPublicById(user.id), ...session };
}

// Refresh-token rotation with reuse detection: a revoked token being presented again
// means it was stolen or replayed, so every session for that user is killed.
export async function refresh(rawToken, meta) {
  if (!rawToken) throw AppError.unauthorized('Refresh token missing', 'REFRESH_MISSING');

  const row = await tokenRepository.findRefreshByHash(hashToken(rawToken));
  if (!row) throw AppError.unauthorized('Invalid refresh token', 'REFRESH_INVALID');

  if (row.revoked_at) {
    await tokenRepository.revokeAllRefreshForUser(row.user_id);
    logger.warn('Refresh token reuse detected, all sessions revoked', { userId: row.user_id });
    throw AppError.unauthorized('Session expired, please log in again', 'REFRESH_REUSED');
  }
  if (new Date(row.expires_at) < new Date()) {
    throw AppError.unauthorized('Session expired, please log in again', 'REFRESH_EXPIRED');
  }

  const user = await userRepository.findAuthContextById(row.user_id);
  if (!user || user.status !== 'active') throw AppError.unauthorized('Account unavailable', 'ACCOUNT_UNAVAILABLE');

  return withTransaction(async (conn) => {
    const claimed = await tokenRepository.revokeRefresh(row.id, conn); // atomic: only one caller wins
    if (!claimed) throw AppError.unauthorized('Session expired, please log in again', 'REFRESH_REUSED');
    return issueSession(user, meta, conn);
  });
}

export async function logout(rawToken) {
  if (!rawToken) return;
  const row = await tokenRepository.findRefreshByHash(hashToken(rawToken));
  if (row && !row.revoked_at) await tokenRepository.revokeRefresh(row.id);
}

export async function logoutAll(userId) {
  await tokenRepository.revokeAllRefreshForUser(userId);
}

export async function verifyEmail(rawToken) {
  const row = await tokenRepository.findValidAuthToken(hashToken(rawToken), 'email_verify');
  if (!row) throw AppError.badRequest('This verification link is invalid or has expired', 'LINK_INVALID');

  await withTransaction(async (conn) => {
    const claimed = await tokenRepository.markAuthTokenUsed(row.id, conn);
    if (!claimed) throw AppError.badRequest('This verification link has already been used', 'LINK_INVALID');
    await userRepository.markEmailVerified(row.user_id, conn);
  });
}

export async function resendVerification(userId) {
  const user = await userRepository.findAuthContextById(userId);
  if (user.email_verified_at) throw AppError.badRequest('Email is already verified', 'ALREADY_VERIFIED');

  const verify = generateOpaqueToken(32);
  await withTransaction(async (conn) => {
    await tokenRepository.invalidateUserAuthTokens(userId, 'email_verify', conn);
    await tokenRepository.createAuthToken(
      { userId, type: 'email_verify', tokenHash: verify.hash, expiresAt: addHours(24) },
      conn,
    );
  });
  const profile = await userRepository.findPublicById(userId);
  // Awaited on purpose: if the email cannot be sent, tell the user (EMAIL_SEND_FAILED) instead of silently succeeding.
  await mailService.sendVerificationEmail(user.email, verify.token, { name: profile?.first_name });
}

// Always resolves, so the response never reveals whether an email is registered.
export async function forgotPassword(email) {
  const record = await userRepository.findByEmailWithPassword(email);
  if (!record || record.status !== 'active') return;

  const reset = generateOpaqueToken(32);
  await withTransaction(async (conn) => {
    await tokenRepository.invalidateUserAuthTokens(record.id, 'password_reset', conn);
    await tokenRepository.createAuthToken(
      { userId: record.id, type: 'password_reset', tokenHash: reset.hash, expiresAt: addHours(1) },
      conn,
    );
  });
  const profile = await userRepository.findPublicById(record.id);
  // Fire and forget: the response must look identical whether or not the address exists (and whether or not sending worked).
  mailService.sendPasswordResetEmail(email, reset.token, { name: profile?.first_name }).catch(() => {});
}

export async function resetPassword({ token, password }) {
  const row = await tokenRepository.findValidAuthToken(hashToken(token), 'password_reset');
  if (!row) throw AppError.badRequest('This reset link is invalid or has expired', 'LINK_INVALID');

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  await withTransaction(async (conn) => {
    const claimed = await tokenRepository.markAuthTokenUsed(row.id, conn);
    if (!claimed) throw AppError.badRequest('This reset link has already been used', 'LINK_INVALID');
    await userRepository.updatePassword(row.user_id, passwordHash, conn);
    await tokenRepository.revokeAllRefreshForUser(row.user_id, conn); // force re-login everywhere
  });
  logger.info('Password reset', { userId: row.user_id });
}

export async function getMe(userId) {
  const user = await userRepository.findPublicById(userId);
  if (!user) throw AppError.notFound('User not found');
  return user;
}
