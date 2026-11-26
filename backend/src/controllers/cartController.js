import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as svc from '../services/cartService.js';

export const get = asyncHandler(async (req, res) => ok(res, { cart: await svc.getCart(req.user) }));
export const add = asyncHandler(async (req, res) => ok(res, { cart: await svc.addItem(req.user, req.body) }, 201));
export const setQuantity = asyncHandler(async (req, res) => ok(res, { cart: await svc.setQuantity(req.user, req.params.productId, req.body.quantity) }));
export const remove = asyncHandler(async (req, res) => ok(res, { cart: await svc.removeItem(req.user, req.params.productId) }));
export const clear = asyncHandler(async (req, res) => ok(res, { cart: await svc.clear(req.user) }));
