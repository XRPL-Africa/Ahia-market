import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { uploadSingle } from '../middlewares/upload.js';
import { authLimiter } from '../middlewares/rateLimiters.js';
import { updateProfileSchema, changePasswordSchema } from '../validators/userValidator.js';
import * as ctrl from '../controllers/userController.js';

const router = Router();
router.use(authenticate);
router.get('/me', ctrl.getMe);
router.patch('/me', validate({ body: updateProfileSchema }), ctrl.updateMe);
router.post('/me/avatar', uploadSingle('avatar'), ctrl.setAvatar);
router.post('/me/change-password', authLimiter, validate({ body: changePasswordSchema }), ctrl.changePassword);
export default router;
