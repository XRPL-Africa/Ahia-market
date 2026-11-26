import { Router } from 'express';
import { authenticate, requireVerifiedEmail } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { uploadFields } from '../middlewares/upload.js';
import { submitKycSchema } from '../validators/kycValidator.js';
import * as ctrl from '../controllers/kycController.js';

const router = Router();
router.use(authenticate);
router.get('/status', ctrl.status);
// multipart/form-data: idType, idNumber, idFile (required), selfie (optional)
router.post(
  '/',
  requireVerifiedEmail,
  uploadFields([{ name: 'idFile', maxCount: 1 }, { name: 'selfie', maxCount: 1 }]),
  validate({ body: submitKycSchema }),
  ctrl.submit,
);
export default router;
