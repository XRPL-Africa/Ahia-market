import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { createReportSchema } from '../validators/reportValidator.js';
import * as ctrl from '../controllers/reportController.js';

const router = Router();
router.post('/', authenticate, validate({ body: createReportSchema }), ctrl.create);
export default router;
