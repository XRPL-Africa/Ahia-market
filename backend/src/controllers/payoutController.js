import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as accounts from '../services/payoutAccountService.js';
import * as payouts from '../services/payoutService.js';

export const listAccounts = asyncHandler(async (req, res) => ok(res, { accounts: await accounts.list(req.user) }));
export const createAccount = asyncHandler(async (req, res) => ok(res, { account: await accounts.create(req.user, req.body) }, 201));
export const setDefault = asyncHandler(async (req, res) => ok(res, { accounts: await accounts.setDefault(req.user, req.params.id) }));
export const removeAccount = asyncHandler(async (req, res) => { await accounts.remove(req.user, req.params.id); ok(res); });

export const requestPayout = asyncHandler(async (req, res) => ok(res, { payout: await payouts.request(req.user, req.body) }, 201));
export const listPayouts = asyncHandler(async (req, res) => ok(res, { payouts: await payouts.listMine(req.user, req.query) }));

// admin
export const adminList = asyncHandler(async (req, res) => ok(res, { payouts: await payouts.adminList(req.query) }));
export const adminProcessing = asyncHandler(async (req, res) => { await payouts.markProcessing(req.user.id, req.params.id); ok(res); });
export const adminPaid = asyncHandler(async (req, res) => { await payouts.markPaid(req.user.id, req.params.id, req.body); ok(res); });
export const adminFail = asyncHandler(async (req, res) => { await payouts.markFailed(req.user.id, req.params.id, req.body.reason); ok(res); });
