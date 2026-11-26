import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParam } from '../validators/common.js';
import * as ctrl from '../controllers/paymentController.js';

const router = Router();
router.use(authenticate);
router.get('/', ctrl.listWallets);
router.post('/xaman/connect', ctrl.startConnect);
router.get('/xaman/connect/:uuid', validate({ params: z.object({ uuid: z.string().uuid() }) }), ctrl.resolveConnect);
router.delete('/:id', validate({ params: idParam() }), ctrl.removeWallet);
export default router;
