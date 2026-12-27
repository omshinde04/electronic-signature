import { env } from '../config/env.js';

export const ACCESS_COOKIE_NAME = 'arobix_access';
export const REFRESH_COOKIE_NAME = 'arobix_refresh';
export const ORG_COOKIE_NAME = 'arobix_org';

function baseCookieOptions() {
  return {
    httpOnly: true,
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
  };
}

/**
 * Sets HTTP-only access, refresh, and active-organization cookies on the response.
 */
export function setAuthCookies(res, { accessToken, refreshToken, organizationId }) {
  const base = baseCookieOptions();

  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    ...base,
    path: '/',
    maxAge: 15 * 60 * 1000,
  });

  if (refreshToken) {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      ...base,
      path: '/api/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  if (organizationId) {
    res.cookie(ORG_COOKIE_NAME, organizationId, {
      ...base,
      path: '/',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
}

/**
 * Clears all platform authentication cookies.
 */
export function clearAuthCookies(res) {
  const base = baseCookieOptions();
  res.clearCookie(ACCESS_COOKIE_NAME, { ...base, path: '/' });
  res.clearCookie(REFRESH_COOKIE_NAME, { ...base, path: '/api/auth' });
  res.clearCookie(ORG_COOKIE_NAME, { ...base, path: '/' });
}
