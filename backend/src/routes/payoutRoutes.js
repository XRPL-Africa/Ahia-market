import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParam, paginationQuery } from '../validators/common.js';
import { createPayoutAccountSchema, requestPayoutSchema } from '../validators/payoutValidator.js';
import * as ctrl from '../controllers/payoutController.js';

const router = Router();
router.use(authenticate);

router.get('/accounts', ctrl.listAccounts);
router.post('/accounts', validate({ body: createPayoutAccountSchema }), ctrl.createAccount);
router.post('/accounts/:id/default', validate({ params: idParam() }), ctrl.setDefault);
router.delete('/accounts/:id', validate({ params: idParam() }), ctrl.removeAccount);

router.get('/', validate({ query: paginationQuery }), ctrl.listPayouts);
router.post('/', validate({ body: requestPayoutSchema }), ctrl.requestPayout);
export default router;
