import { Router } from 'express';
import * as ctrl from '../controllers/paymentController.js';

// Only mounted when PAYMENTS_MOCK=true. Simulates "buyer paid" / "buyer signed in Xaman".
const router = Router();
router.post('/mock-pay/:reference', ctrl.mockPay);
router.post('/mock-sign/:uuid', ctrl.mockSign);
export default router;
