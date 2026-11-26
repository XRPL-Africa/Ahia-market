import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { paginationQuery } from '../validators/common.js';
import * as ctrl from '../controllers/notificationController.js';

const router = Router();
router.use(authenticate);
router.get('/', validate({ query: paginationQuery.extend({ unread: z.enum(['true', 'false']).optional() }) }), ctrl.list);
router.post('/read', validate({ body: ctrl.markReadSchema }), ctrl.markRead);
export default router;
