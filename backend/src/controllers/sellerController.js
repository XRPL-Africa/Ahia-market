import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as sellerService from '../services/sellerService.js';
import * as orders from '../services/orderService.js';

export const summary = asyncHandler(async (req, res) => ok(res, await sellerService.summary(req.user)));
export const listOrders = asyncHandler(async (req, res) => ok(res, await orders.listSellerOrders(req.user, req.query)));
export const orderDetail = asyncHandler(async (req, res) => ok(res, { sellerOrder: await orders.getSellerOrderForSeller(req.user, req.params.id) }));
export const ship = asyncHandler(async (req, res) => ok(res, { sellerOrder: await orders.markShipped(req.user, req.params.id) }));
export const deliver = asyncHandler(async (req, res) => ok(res, { sellerOrder: await orders.markDelivered(req.user, req.params.id) }));
