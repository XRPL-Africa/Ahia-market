import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParam } from '../validators/common.js';
import { createReviewSchema, reviewsQuery } from '../validators/reviewValidator.js';
import * as svc from '../services/reviewService.js';

const router = Router({ mergeParams: true }); // mounted at /products/:id/reviews

router.get('/', validate({ params: idParam(), query: reviewsQuery }), asyncHandler(async (req, res) => ok(res, await svc.list(req.params.id, req.query))));
router.post('/', authenticate, validate({ params: idParam(), body: createReviewSchema }),
  asyncHandler(async (req, res) => ok(res, await svc.create(req.user, req.params.id, req.body), 201)));
export default router;
