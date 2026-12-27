import { AppError } from '../utils/appError.js';

/**
 * Fallback middleware for unmatched API routes.
 */
export function notFoundHandler(req, _res, next) {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`, 'NOT_FOUND'));
}
