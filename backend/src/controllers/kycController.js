import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { offsetOf } from '../validators/common.js';
import * as kycService from '../services/kycService.js';

export const submit = asyncHandler(async (req, res) => ok(res, await kycService.submit(req.user, req.body, req.files), 201));
export const status = asyncHandler(async (req, res) => ok(res, await kycService.status(req.user)));

// ---- admin
export const adminList = asyncHandler(async (req, res) => {
  const paging = { limit: req.query.limit, offset: offsetOf(req.query) };
  ok(res, { submissions: await kycService.adminList({ status: req.query.status }, paging) });
});
export const adminDetail = asyncHandler(async (req, res) => ok(res, { submission: await kycService.adminDetail(req.user.id, req.params.id) }));
export const adminFile = asyncHandler(async (req, res) => {
  const file = await kycService.adminFilePath(req.user.id, req.params.id, req.params.which === 'selfie' ? 'selfie' : 'id');
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(file);
});
export const adminApprove = asyncHandler(async (req, res) => { await kycService.approve(req.user.id, req.params.id); ok(res); });
export const adminReject = asyncHandler(async (req, res) => { await kycService.reject(req.user.id, req.params.id, req.body.reason); ok(res); });
