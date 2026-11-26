import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as payments from '../services/paymentService.js';
import * as paystack from '../providers/paystack.js';
import * as xaman from '../providers/xaman.js';

export const paystackWebhook = asyncHandler(async (req, res) => {
  await payments.handlePaystackWebhook(req.rawBody, req.get('x-paystack-signature'), req.body);
  res.sendStatus(200);
});

// ---- Xaman wallet connect
export const listWallets = asyncHandler(async (req, res) => ok(res, { wallets: await payments.listWallets(req.user) }));
export const startConnect = asyncHandler(async (req, res) => ok(res, await payments.startWalletConnect(req.user), 201));
export const resolveConnect = asyncHandler(async (req, res) => ok(res, await payments.resolveWalletConnect(req.user, req.params.uuid)));
export const removeWallet = asyncHandler(async (req, res) => { await payments.removeWallet(req.user, req.params.id); ok(res); });

// ---- dev helpers (only mounted when PAYMENTS_MOCK=true)
// ?paidMinor=<kobo> simulates Paystack charging more (fees on the customer) or less than the order total.
export const mockPay = asyncHandler(async (req, res) => {
  paystack.mockMarkPaid(req.params.reference, req.query.paidMinor ? Number(req.query.paidMinor) : undefined);
  ok(res, { paid: true });
});
export const mockSign = asyncHandler(async (req, res) => ok(res, { txid: xaman.mockSign(req.params.uuid) }));
