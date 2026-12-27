import { prisma } from '../config/prisma.js';
import { verifyAccessToken } from '../utils/crypto.js';
import { ACCESS_COOKIE_NAME, ORG_COOKIE_NAME } from '../utils/cookies.js';
import { AppError } from '../utils/appError.js';

/**
 * Verifies the HTTP-only access JWT cookie and loads the user's verified
 * active organization membership from PostgreSQL (enforcing tenant isolation).
 */
export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[ACCESS_COOKIE_NAME];
    if (!token) {
      throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      throw new AppError(401, 'Invalid or expired session', 'UNAUTHORIZED');
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        email: true,
        fullName: true,
        isActive: true,
        lastLoginAt: true,
        memberships: {
          include: {
            organization: {
              select: { id: true, name: true, slug: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new AppError(401, 'Account is inactive or unavailable', 'UNAUTHORIZED');
    }

    if (user.memberships.length === 0) {
      throw new AppError(403, 'User does not belong to any organization', 'NO_ORGANIZATION');
    }

    const requestedOrgId =
      req.headers['x-organization-id'] || req.cookies?.[ORG_COOKIE_NAME] || decoded.orgId;

    let activeMembership = user.memberships[0];
    if (requestedOrgId) {
      const matched = user.memberships.find((m) => m.organizationId === requestedOrgId);
      if (!matched) {
        throw new AppError(
          403,
          'You do not have access to the requested organization',
          'FORBIDDEN_TENANT'
        );
      }
      activeMembership = matched;
    }

    req.auth = {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        lastLoginAt: user.lastLoginAt,
      },
      organizationId: activeMembership.organizationId,
      organization: activeMembership.organization,
      role: activeMembership.role,
      memberships: user.memberships,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Enforces role-based access control on the authenticated organization membership.
 * @param  {...string} allowedRoles
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.auth) {
      return next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return next(
        new AppError(
          403,
          `Role ${req.auth.role} is not permitted to perform this action`,
          'FORBIDDEN_ROLE'
        )
      );
    }
    next();
  };
}
