import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as svc from '../services/messageService.js';

export const start = asyncHandler(async (req, res) => ok(res, { conversation: await svc.start(req.user, req.body) }, 201));
export const list = asyncHandler(async (req, res) => ok(res, { conversations: await svc.list(req.user, req.query) }));
export const messages = asyncHandler(async (req, res) => ok(res, { messages: await svc.messages(req.user, req.params.id, req.query) }));
export const send = asyncHandler(async (req, res) => ok(res, { message: await svc.send(req.user, req.params.id, req.body.body) }, 201));
export const unread = asyncHandler(async (req, res) => ok(res, { unread: await svc.unreadCount(req.user) }));
