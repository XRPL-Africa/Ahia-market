import { asyncHandler } from '../utils/asyncHandler.js';
import { env, isProd } from '../config/env.js';
import * as authService from '../services/authService.js';

const REFRESH_COOKIE = 'ahia_rt';

const meta = (req) => ({ ip: req.ip, userAgent: req.get('user-agent')?.slice(0, 255) });

function setRefreshCookie(res, token, expires) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: isProd || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/v1/auth', // only sent to auth endpoints
    expires,
  });
}

const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });

const sessionResponse = (res, status, { user, accessToken, refreshToken, refreshExpiresAt }) => {
  setRefreshCookie(res, refreshToken, refreshExpiresAt);
  res.status(status).json({ success: true, data: { user, accessToken } });
};

export const register = asyncHandler(async (req, res) => {
  sessionResponse(res, 201, await authService.register(req.body, meta(req)));
});

export const login = asyncHandler(async (req, res) => {
  sessionResponse(res, 200, await authService.login(req.body, meta(req)));
});

export const refresh = asyncHandler(async (req, res) => {
  try {
    const s = await authService.refresh(req.cookies?.[REFRESH_COOKIE], meta(req));
    setRefreshCookie(res, s.refreshToken, s.refreshExpiresAt);
    res.json({ success: true, data: { accessToken: s.accessToken } });
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
});

export const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.cookies?.[REFRESH_COOKIE]);
  clearRefreshCookie(res);
  res.json({ success: true, data: null });
});

export const logoutAll = asyncHandler(async (req, res) => {
  await authService.logoutAll(req.user.id);
  clearRefreshCookie(res);
  res.json({ success: true, data: null });
});

export const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { user: await authService.getMe(req.user.id) } });
});

export const verifyEmail = asyncHandler(async (req, res) => {
  await authService.verifyEmail(req.body.token);
  res.json({ success: true, data: null });
});

export const resendVerification = asyncHandler(async (req, res) => {
  await authService.resendVerification(req.user.id);
  res.json({ success: true, data: null });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  await authService.forgotPassword(req.body.email);
  res.json({ success: true, data: { message: 'If that email is registered, a reset link has been sent.' } });
});

export const resetPassword = asyncHandler(async (req, res) => {
  await authService.resetPassword(req.body);
  clearRefreshCookie(res);
  res.json({ success: true, data: null });
});
