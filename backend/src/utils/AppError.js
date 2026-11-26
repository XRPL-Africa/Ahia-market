export class AppError extends Error {
  constructor(statusCode, message, code = 'ERROR', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }

  static badRequest(msg = 'Bad request', code = 'BAD_REQUEST', details) { return new AppError(400, msg, code, details); }
  static unauthorized(msg = 'Authentication required', code = 'UNAUTHORIZED') { return new AppError(401, msg, code); }
  static forbidden(msg = 'Forbidden', code = 'FORBIDDEN') { return new AppError(403, msg, code); }
  static notFound(msg = 'Not found', code = 'NOT_FOUND') { return new AppError(404, msg, code); }
  static conflict(msg = 'Conflict', code = 'CONFLICT') { return new AppError(409, msg, code); }
}
