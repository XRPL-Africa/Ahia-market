import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as userService from '../services/userService.js';
import * as authService from '../services/authService.js';

export const getMe = asyncHandler(async (req, res) => ok(res, { user: await authService.getMe(req.user.id) }));
export const updateMe = asyncHandler(async (req, res) => ok(res, { user: await userService.updateProfile(req.user.id, req.body) }));
export const setAvatar = asyncHandler(async (req, res) => ok(res, { user: await userService.setAvatar(req.user.id, req.file) }));
export const changePassword = asyncHandler(async (req, res) => {
  await userService.changePassword(req.user.id, req.body);
  res.clearCookie('ahia_rt', { path: '/api/v1/auth' });
  ok(res, { message: 'Password changed. Please log in again.' });
});
