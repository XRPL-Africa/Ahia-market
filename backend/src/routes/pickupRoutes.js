import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as repo from '../repositories/pickupRepository.js';

const router = Router();
// Campus meetup spots for the logged-in user's university.
router.get('/', authenticate, asyncHandler(async (req, res) => ok(res, { pickupPoints: await repo.listForUniversity(req.user.university_id) })));
export default router;
