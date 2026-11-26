import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { offsetOf } from '../validators/common.js';
import * as repo from '../repositories/reportRepository.js';

export const create = asyncHandler(async (req, res) => ok(res, { id: await repo.create({ reporterId: req.user.id, ...req.body }) }, 201));
export const adminList = asyncHandler(async (req, res) => ok(res, { reports: await repo.list({ status: req.query.status, limit: req.query.limit, offset: offsetOf(req.query) }) }));
export const adminUpdate = asyncHandler(async (req, res) => { await repo.setStatus(req.params.id, req.body.status); ok(res); });
