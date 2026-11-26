import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParam } from '../validators/common.js';
import { kycListQuery, rejectKycSchema } from '../validators/kycValidator.js';
import { createCategorySchema, updateCategorySchema } from '../validators/categoryValidator.js';
import { adminRefundsQuery, resolveRefundSchema, markRefundPaidSchema } from '../validators/refundValidator.js';
import { adminPayoutsQuery, markPayoutPaidSchema, failPayoutSchema } from '../validators/payoutValidator.js';
import { adminReportsQuery, updateReportSchema } from '../validators/reportValidator.js';
import * as v from '../validators/adminValidator.js';
import { paginationQuery } from '../validators/common.js';
import * as kyc from '../controllers/kycController.js';
import * as category from '../controllers/categoryController.js';
import * as refund from '../controllers/refundController.js';
import * as payout from '../controllers/payoutController.js';
import * as report from '../controllers/reportController.js';
import * as admin from '../controllers/adminController.js';

const router = Router();
router.use(authenticate, requireRole('admin'));
const id = { params: idParam() };

// KYC review
router.get('/kyc', validate({ query: paginationQuery.merge(kycListQuery) }), kyc.adminList);
router.get('/kyc/:id', validate(id), kyc.adminDetail);
router.get('/kyc/:id/file/:which', validate({ params: idParam().extend({ which: z.enum(['id', 'selfie']) }) }), kyc.adminFile);
router.post('/kyc/:id/approve', validate(id), kyc.adminApprove);
router.post('/kyc/:id/reject', validate({ ...id, body: rejectKycSchema }), kyc.adminReject);

// Catalog + campus data
router.post('/categories', validate({ body: createCategorySchema }), category.create);
router.patch('/categories/:id', validate({ ...id, body: updateCategorySchema }), category.update);
router.post('/universities', validate({ body: v.createUniversitySchema }), admin.createUniversity);
router.patch('/universities/:id', validate({ ...id, body: v.setUniversityActiveSchema }), admin.setUniversityActive);
router.post('/pickup-points', validate({ body: v.createPickupPointSchema }), admin.createPickupPoint);
router.patch('/products/:id', validate({ ...id, body: v.moderateProductSchema }), admin.moderateProduct);

// Money
router.get('/payment-issues', validate({ query: paginationQuery }), admin.listPaymentIssues);
router.get('/refunds', validate({ query: adminRefundsQuery }), refund.adminList);
router.post('/refunds/:id/approve', validate({ ...id, body: resolveRefundSchema }), refund.adminApprove);
router.post('/refunds/:id/reject', validate({ ...id, body: resolveRefundSchema }), refund.adminReject);
router.post('/refunds/:id/mark-paid', validate({ ...id, body: markRefundPaidSchema }), refund.adminMarkPaid);
router.get('/payouts', validate({ query: adminPayoutsQuery }), payout.adminList);
router.post('/payouts/:id/processing', validate(id), payout.adminProcessing);
router.post('/payouts/:id/paid', validate({ ...id, body: markPayoutPaidSchema }), payout.adminPaid);
router.post('/payouts/:id/fail', validate({ ...id, body: failPayoutSchema }), payout.adminFail);

// Trust & safety
router.get('/reports', validate({ query: adminReportsQuery }), report.adminList);
router.patch('/reports/:id', validate({ ...id, body: updateReportSchema }), report.adminUpdate);
router.get('/flags', validate({ query: v.adminFlagsQuery }), admin.listFlags);
router.post('/flags/:id/resolve', validate(id), admin.resolveFlag);
router.get('/users', validate({ query: v.adminUsersQuery }), admin.listUsers);
router.patch('/users/:id/status', validate({ ...id, body: v.setUserStatusSchema }), admin.setUserStatus);

export default router;
