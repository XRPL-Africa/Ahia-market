import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { AppError } from '../utils/AppError.js';
import { offsetOf } from '../validators/common.js';
import * as universityRepository from '../repositories/universityRepository.js';
import * as pickupRepository from '../repositories/pickupRepository.js';
import * as userRepository from '../repositories/userRepository.js';
import * as tokenRepository from '../repositories/tokenRepository.js';
import * as flagRepository from '../repositories/flagRepository.js';
import * as productRepository from '../repositories/productRepository.js';
import * as auditRepository from '../repositories/auditRepository.js';
import { audit } from '../services/auditService.js';

export const createUniversity = asyncHandler(async (req, res) => {
  try {
    const id = await universityRepository.create(req.body);
    if (!id) throw AppError.badRequest('Unknown country code', 'INVALID_COUNTRY');
    await audit({ actorId: req.user.id, action: 'university.create', entityType: 'university', entityId: id });
    ok(res, { id }, 201);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw AppError.conflict('That university already exists');
    throw err;
  }
});
export const setUniversityActive = asyncHandler(async (req, res) => { await universityRepository.setActive(req.params.id, req.body.active); ok(res); });

export const createPickupPoint = asyncHandler(async (req, res) => ok(res, { id: await pickupRepository.create(req.body) }, 201));

export const listUsers = asyncHandler(async (req, res) => ok(res, { users: await userRepository.search({ q: req.query.q, limit: req.query.limit, offset: offsetOf(req.query) }) }));
export const setUserStatus = asyncHandler(async (req, res) => {
  if (req.params.id === req.user.id) throw AppError.badRequest('You cannot change your own status');
  await userRepository.setAccountStatus(req.params.id, req.body.status);
  if (req.body.status === 'suspended') await tokenRepository.revokeAllRefreshForUser(req.params.id); // kicks them out everywhere
  await audit({ actorId: req.user.id, action: `user.${req.body.status}`, entityType: 'user', entityId: req.params.id });
  ok(res);
});

export const listFlags = asyncHandler(async (req, res) => ok(res, { flags: await flagRepository.list({ unresolvedOnly: req.query.all !== 'true', limit: req.query.limit, offset: offsetOf(req.query) }) }));
export const resolveFlag = asyncHandler(async (req, res) => { await flagRepository.resolve(req.params.id); ok(res); });

export const moderateProduct = asyncHandler(async (req, res) => {
  const p = await productRepository.findById(req.params.id);
  if (!p) throw AppError.notFound('Product not found');
  await productRepository.update(req.params.id, { status: req.body.status });
  await audit({ actorId: req.user.id, action: `product.${req.body.status}`, entityType: 'product', entityId: req.params.id });
  ok(res);
});

// Payments that reached Paystack or the XRP Ledger but did not match the order (wrong amount) or arrived after expiry.
// An admin refunds or reconciles these by hand.
export const listPaymentIssues = asyncHandler(async (req, res) => {
  const issues = await auditRepository.listByActions(['payment.problem', 'payment.late'], { limit: req.query.limit, offset: offsetOf(req.query) });
  ok(res, { issues });
});
