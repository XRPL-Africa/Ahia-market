import { ZodError } from 'zod';
import { AppError } from '../utils/AppError.js';
import { logger } from '../config/logger.js';
import { isProd } from '../config/env.js';

export function notFound(req, _res, next) {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`, 'ROUTE_NOT_FOUND'));
}

function normalize(err) {
  if (err instanceof AppError) return err;

  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return AppError.badRequest('Validation failed', 'VALIDATION_ERROR', details);
  }
  if (err?.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') return new AppError(413, 'File too large (max 5MB)', 'FILE_TOO_LARGE');
    return AppError.badRequest(`Upload error: ${err.message}`, 'UPLOAD_ERROR');
  }
  if (err?.type === 'entity.parse.failed') {
    return AppError.badRequest('Malformed JSON body', 'INVALID_JSON');
  }
  if (err?.type === 'entity.too.large') {
    return new AppError(413, 'Request body too large', 'PAYLOAD_TOO_LARGE');
  }
  if (err?.code === 'ER_DUP_ENTRY') {
    return AppError.conflict('That record already exists', 'DUPLICATE');
  }
  return null;
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  const known = normalize(err);
  const e = known ?? new AppError(500, 'Something went wrong', 'INTERNAL_ERROR');

  const ctx = { method: req.method, url: req.originalUrl, userId: req.user?.id, code: e.code };
  if (e.statusCode >= 500) {
    logger.error(err?.stack || String(err), ctx);
  } else {
    logger.debug(`${e.statusCode} ${e.code}: ${e.message}`, ctx);
  }

  res.status(e.statusCode).json({
    success: false,
    error: {
      code: e.code,
      message: e.message,
      ...(e.details ? { details: e.details } : {}),
      ...(!isProd && e.statusCode >= 500 ? { stack: err?.stack } : {}),
    },
  });
}
