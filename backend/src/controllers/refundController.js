import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { offsetOf } from '../validators/common.js';
import * as svc from '../services/refundService.js';

// buyer
export const request = asyncHandler(async (req, res) => ok(res, { refund: await svc.request(req.user, req.params.id, req.body) }, 201));
export const cancel = asyncHandler(async (req, res) => { await svc.cancelByBuyer(req.user, req.params.id); ok(res); });

// admin
export const adminList = asyncHandler(async (req, res) => ok(res, { refunds: await svc.adminList({ status: req.query.status, limit: req.query.limit, offset: offsetOf(req.query) }) }));
export const adminApprove = asyncHandler(async (req, res) => ok(res, await svc.approve(req.user.id, req.params.id, req.body.note)));
export const adminReject = asyncHandler(async (req, res) => { await svc.reject(req.user.id, req.params.id, req.body.note); ok(res); });
export const adminMarkPaid = asyncHandler(async (req, res) => { await svc.markPaid(req.user.id, req.params.id, req.body.txHash); ok(res); });
