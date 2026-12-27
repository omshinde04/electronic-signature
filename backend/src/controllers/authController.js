import {
  registerOrganizationUser,
  loginUser,
  refreshUserSession,
  logoutUserSession,
  switchOrganization,
} from '../services/authService.js';
import {
  setAuthCookies,
  clearAuthCookies,
  REFRESH_COOKIE_NAME,
  ORG_COOKIE_NAME,
} from '../utils/cookies.js';

export async function registerController(req, res, next) {
  try {
    const result = await registerOrganizationUser({
      ...req.body,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      organizationId: result.organizationId,
    });

    res.status(201).json({ success: true, data: result.session });
  } catch (err) {
    next(err);
  }
}

export async function loginController(req, res, next) {
  try {
    const result = await loginUser({
      ...req.body,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      organizationId: result.organizationId,
    });

    res.status(200).json({ success: true, data: result.session });
  } catch (err) {
    next(err);
  }
}

export async function refreshController(req, res, next) {
  try {
    const result = await refreshUserSession({
      rawRefreshToken: req.cookies?.[REFRESH_COOKIE_NAME],
      requestedOrgId: req.cookies?.[ORG_COOKIE_NAME],
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      organizationId: result.organizationId,
    });

    res.status(200).json({ success: true, data: result.session });
  } catch (err) {
    clearAuthCookies(res);
    next(err);
  }
}

export async function logoutController(req, res, next) {
  try {
    await logoutUserSession({
      rawRefreshToken: req.cookies?.[REFRESH_COOKIE_NAME],
    });
    clearAuthCookies(res);
    res.status(200).json({ success: true, data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
}

export async function meController(req, res) {
  res.status(200).json({
    success: true,
    data: {
      user: req.auth.user,
      activeOrganization: req.auth.organization,
      role: req.auth.role,
      memberships: req.auth.memberships.map((m) => ({
        id: m.id,
        role: m.role,
        organization: m.organization,
      })),
    },
  });
}

export async function switchOrgController(req, res, next) {
  try {
    const result = await switchOrganization({
      auth: req.auth,
      targetOrganizationId: req.body.organizationId,
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      organizationId: result.organizationId,
    });

    res.status(200).json({ success: true, data: result.session });
  } catch (err) {
    next(err);
  }
}
