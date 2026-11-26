import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParam } from '../validators/common.js';
import { sellerOrdersQuery } from '../validators/orderValidator.js';
import * as ctrl from '../controllers/sellerController.js';

const router = Router();
router.use(authenticate);
router.get('/summary', ctrl.summary);
router.get('/orders', validate({ query: sellerOrdersQuery }), ctrl.listOrders);
router.get('/orders/:id', validate({ params: idParam() }), ctrl.orderDetail);
router.post('/orders/:id/ship', validate({ params: idParam() }), ctrl.ship);
router.post('/orders/:id/deliver', validate({ params: idParam() }), ctrl.deliver);
export default router;
