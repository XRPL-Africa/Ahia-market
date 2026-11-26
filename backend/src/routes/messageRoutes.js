import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { messageLimiter } from '../middlewares/rateLimiters.js';
import { idParam } from '../validators/common.js';
import { startConversationSchema, sendMessageSchema, messagesQuery, conversationsQuery } from '../validators/messageValidator.js';
import * as ctrl from '../controllers/messageController.js';

const router = Router();
router.use(authenticate);
router.get('/', validate({ query: conversationsQuery }), ctrl.list);
router.get('/unread-count', ctrl.unread);
router.post('/', messageLimiter, validate({ body: startConversationSchema }), ctrl.start);
router.get('/:id/messages', validate({ params: idParam(), query: messagesQuery }), ctrl.messages);
router.post('/:id/messages', messageLimiter, validate({ params: idParam(), body: sendMessageSchema }), ctrl.send);
export default router;
