import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParam } from '../validators/common.js';
import { addToCartSchema, setQuantitySchema } from '../validators/cartValidator.js';
import * as ctrl from '../controllers/cartController.js';

const router = Router();
router.use(authenticate);
router.get('/', ctrl.get);
router.post('/items', validate({ body: addToCartSchema }), ctrl.add);
router.patch('/items/:productId', validate({ params: idParam('productId'), body: setQuantitySchema }), ctrl.setQuantity);
router.delete('/items/:productId', validate({ params: idParam('productId') }), ctrl.remove);
router.delete('/', ctrl.clear);
export default router;
