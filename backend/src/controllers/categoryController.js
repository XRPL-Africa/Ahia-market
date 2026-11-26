import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as svc from '../services/categoryService.js';

export const list = asyncHandler(async (_req, res) => ok(res, { categories: await svc.tree() }));
export const create = asyncHandler(async (req, res) => ok(res, { category: await svc.create(req.body) }, 201));
export const update = asyncHandler(async (req, res) => ok(res, { category: await svc.update(req.params.id, req.body) }));
