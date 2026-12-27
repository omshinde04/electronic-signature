import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';

export const SIGNER_COOKIE_NAME = 'arobix_signer';

/**
 * Signs a short-lived HTTP-only JWT scoped strictly to a recipient signing session.
 */
export function signSignerSessionToken(claims) {
  return jwt.sign(claims, env.SIGNER_SESSION_SECRET, {
    expiresIn: '30m',
    issuer: 'arobix-sign-signer',
  });
}

/**
 * Sets the HTTP-only signer session cookie on the response.
 */
export function setSignerSessionCookie(res, claims) {
  const token = signSignerSessionToken(claims);
  res.cookie(SIGNER_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    path: '/api/signing',
    maxAge: 30 * 60 * 1000,
  });
}

/**
 * Clears the signer session cookie.
 */
export function clearSignerSessionCookie(res) {
  res.clearCookie(SIGNER_COOKIE_NAME, {
    httpOnly: true,
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    path: '/api/signing',
  });
}

/**
 * Middleware authenticating an external or internal recipient via HTTP-only signer session cookie.
 */
export function requireSignerSession(req, _res, next) {
  const token = req.cookies?.[SIGNER_COOKIE_NAME];
  if (!token) {
    return next(
      new AppError(401, 'Signer session required. Please verify your signing link.', 'SIGNER_SESSION_REQUIRED')
    );
  }

  try {
    const decoded = jwt.verify(token, env.SIGNER_SESSION_SECRET, {
      issuer: 'arobix-sign-signer',
    });
    req.signerSession = decoded;
    return next();
  } catch {
    return next(
      new AppError(401, 'Signer session expired. Please reopen your signing link.', 'SIGNER_SESSION_EXPIRED')
    );
  }
}
