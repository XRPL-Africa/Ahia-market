import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as repo from '../repositories/wishlistRepository.js';
import { getVisible } from '../services/productService.js';

export const list = asyncHandler(async (req, res) => ok(res, { items: await repo.list(req.user.id) }));
export const add = asyncHandler(async (req, res) => {
  await getVisible(req.user, req.params.productId); // same visibility rules as browsing
  await repo.add(req.user.id, req.params.productId);
  ok(res, { items: await repo.list(req.user.id) }, 201);
});
export const remove = asyncHandler(async (req, res) => {
  await repo.remove(req.user.id, req.params.productId);
  ok(res, { items: await repo.list(req.user.id) });
});
