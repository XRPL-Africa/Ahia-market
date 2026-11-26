import { z } from 'zod';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { offsetOf } from '../validators/common.js';
import * as svc from '../services/notificationService.js';

export const markReadSchema = z.object({ ids: z.array(z.number().int().positive()).max(100).optional() });

export const list = asyncHandler(async (req, res) => {
  const q = req.query;
  const notifications = await svc.listFor(req.user.id, { unreadOnly: q.unread === 'true', limit: q.limit, offset: offsetOf(q) });
  ok(res, { notifications, unread: await svc.unreadCount(req.user.id) });
});

export const markRead = asyncHandler(async (req, res) => {
  await svc.markRead(req.user.id, req.body.ids);
  ok(res, { unread: await svc.unreadCount(req.user.id) });
});
