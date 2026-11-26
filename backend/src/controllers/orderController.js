import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as orders from '../services/orderService.js';
import * as payments from '../services/paymentService.js';

export const checkout = asyncHandler(async (req, res) => ok(res, await orders.checkout(req.user, req.body), 201));
export const list = asyncHandler(async (req, res) => ok(res, await orders.listBuyerOrders(req.user, req.query)));
export const detail = asyncHandler(async (req, res) => ok(res, { order: await orders.getBuyerOrder(req.user.id, req.params.id) }));
export const cancel = asyncHandler(async (req, res) => { await orders.cancelBuyerOrder(req.user, req.params.id); ok(res); });
export const verifyPayment = asyncHandler(async (req, res) => ok(res, await payments.verifyForBuyer(req.user, req.params.id)));

export const sellerOrderDetail = asyncHandler(async (req, res) => ok(res, { sellerOrder: await orders.getSellerOrderForBuyer(req.user, req.params.id) }));
export const confirmReceipt = asyncHandler(async (req, res) => ok(res, { sellerOrder: await orders.confirmReceipt(req.user, req.params.id) }));
