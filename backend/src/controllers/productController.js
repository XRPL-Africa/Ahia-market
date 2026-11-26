import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as svc from '../services/productService.js';

export const search = asyncHandler(async (req, res) => ok(res, await svc.search(req.user, req.query)));
export const mine = asyncHandler(async (req, res) => ok(res, await svc.mine(req.user, req.query)));
export const detail = asyncHandler(async (req, res) => ok(res, { product: await svc.detail(req.user, req.params.id) }));
export const create = asyncHandler(async (req, res) => ok(res, { product: await svc.create(req.user, req.body) }, 201));
export const update = asyncHandler(async (req, res) => ok(res, { product: await svc.update(req.user, req.params.id, req.body) }));
export const remove = asyncHandler(async (req, res) => { await svc.remove(req.user, req.params.id); ok(res); });
export const addImages = asyncHandler(async (req, res) => ok(res, { product: await svc.addImages(req.user, req.params.id, req.files) }, 201));
export const deleteImage = asyncHandler(async (req, res) => { await svc.deleteImage(req.user, req.params.id, req.params.imageId); ok(res); });
