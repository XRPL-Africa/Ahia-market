import { Router } from 'express';
import { env } from '../config/env.js';
import authRoutes from './authRoutes.js';
import userRoutes from './userRoutes.js';
import universityRoutes from './universityRoutes.js';
import kycRoutes from './kycRoutes.js';
import categoryRoutes from './categoryRoutes.js';
import productRoutes from './productRoutes.js';
import cartRoutes from './cartRoutes.js';
import wishlistRoutes from './wishlistRoutes.js';
import pickupRoutes from './pickupRoutes.js';
import orderRoutes from './orderRoutes.js';
import sellerRoutes from './sellerRoutes.js';
import walletRoutes from './walletRoutes.js';
import payoutRoutes from './payoutRoutes.js';
import messageRoutes from './messageRoutes.js';
import notificationRoutes from './notificationRoutes.js';
import reportRoutes from './reportRoutes.js';
import webhookRoutes from './webhookRoutes.js';
import adminRoutes from './adminRoutes.js';
import devRoutes from './devRoutes.js';

const router = Router();

router.get('/health', (_req, res) => res.json({ success: true, data: { status: 'ok', time: new Date().toISOString() } }));

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/universities', universityRoutes);
router.use('/kyc', kycRoutes);
router.use('/categories', categoryRoutes);
router.use('/products', productRoutes);
router.use('/cart', cartRoutes);
router.use('/wishlist', wishlistRoutes);
router.use('/pickup-points', pickupRoutes);
router.use('/orders', orderRoutes);
router.use('/seller', sellerRoutes);
router.use('/wallets', walletRoutes);
router.use('/payouts', payoutRoutes);
router.use('/conversations', messageRoutes);
router.use('/notifications', notificationRoutes);
router.use('/reports', reportRoutes);
router.use('/webhooks', webhookRoutes);
router.use('/admin', adminRoutes);
if (env.PAYMENTS_MOCK) router.use('/dev', devRoutes);

export default router;
