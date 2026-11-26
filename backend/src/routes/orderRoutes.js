import { Router } from 'express';
import { authenticate, requireVerifiedEmail } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParam } from '../validators/common.js';
import { checkoutSchema, orderListQuery } from '../validators/orderValidator.js';
import { requestRefundSchema } from '../validators/refundValidator.js';
import * as ctrl from '../controllers/orderController.js';
import * as refundCtrl from '../controllers/refundController.js';

const router = Router();
router.use(authenticate);

router.post('/checkout', requireVerifiedEmail, validate({ body: checkoutSchema }), ctrl.checkout);
router.get('/', validate({ query: orderListQuery }), ctrl.list);

// per-seller part of an order, from the buyer's side
router.get('/seller-orders/:id', validate({ params: idParam() }), ctrl.sellerOrderDetail);
router.post('/seller-orders/:id/confirm', validate({ params: idParam() }), ctrl.confirmReceipt);
router.post('/seller-orders/:id/refund', validate({ params: idParam(), body: requestRefundSchema }), refundCtrl.request);
router.post('/refunds/:id/cancel', validate({ params: idParam() }), refundCtrl.cancel);

router.get('/:id', validate({ params: idParam() }), ctrl.detail);
router.get('/:id/payment', validate({ params: idParam() }), ctrl.verifyPayment); // poll after paying
router.post('/:id/cancel', validate({ params: idParam() }), ctrl.cancel);
export default router;
