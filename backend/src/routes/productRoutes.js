import { Router } from 'express';
import { authenticate, optionalAuth, requireKyc, requireVerifiedEmail } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { uploadArray } from '../middlewares/upload.js';
import { idParam } from '../validators/common.js';
import { createProductSchema, updateProductSchema, searchProductsQuery, myProductsQuery } from '../validators/productValidator.js';
import * as ctrl from '../controllers/productController.js';
import reviewRoutes from './reviewRoutes.js';

const router = Router();

router.get('/', optionalAuth, validate({ query: searchProductsQuery }), ctrl.search);
router.get('/mine', authenticate, validate({ query: myProductsQuery }), ctrl.mine);
router.get('/:id', optionalAuth, validate({ params: idParam() }), ctrl.detail);

// Selling requires a verified email and an approved ID (KYC).
router.post('/', authenticate, requireVerifiedEmail, requireKyc, validate({ body: createProductSchema }), ctrl.create);
router.patch('/:id', authenticate, validate({ params: idParam(), body: updateProductSchema }), ctrl.update);
router.delete('/:id', authenticate, validate({ params: idParam() }), ctrl.remove);
router.post('/:id/images', authenticate, validate({ params: idParam() }), uploadArray('images', 6), ctrl.addImages);
router.delete('/:id/images/:imageId', authenticate, validate({ params: idParam('id').extend({ imageId: idParam().shape.id }) }), ctrl.deleteImage);

router.use('/:id/reviews', reviewRoutes);

export default router;
