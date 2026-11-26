import { Router } from 'express';
import * as ctrl from '../controllers/paymentController.js';

const router = Router();
// Public, authenticated by HMAC signature instead of a user session.
router.post('/paystack', ctrl.paystackWebhook);
export default router;
