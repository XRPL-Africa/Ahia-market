import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParam } from '../validators/common.js';
import * as ctrl from '../controllers/wishlistController.js';

const router = Router();
router.use(authenticate);
router.get('/', ctrl.list);
router.post('/:productId', validate({ params: idParam('productId') }), ctrl.add);
router.delete('/:productId', validate({ params: idParam('productId') }), ctrl.remove);
export default router;
