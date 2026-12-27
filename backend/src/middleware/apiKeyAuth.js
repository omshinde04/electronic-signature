import { prisma } from '../config/prisma.js';
import { sha256Hex } from '../utils/crypto.js';
import { AppError } from '../utils/appError.js';

/**
 * Authenticates external REST API v1 requests via `Authorization: Bearer esig_...` or `x-api-key`.
 */
export async function requireApiKey(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const rawKey = bearerToken || String(req.headers['x-api-key'] || '').trim();

    if (!rawKey || !rawKey.startsWith('esig_')) {
      throw new AppError(401, 'Valid API key is required', 'API_KEY_REQUIRED');
    }

    const keyHash = sha256Hex(rawKey);
    const keyRecord = await prisma.apiKey.findUnique({
      where: { keyHash },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
      },
    });

    if (!keyRecord || keyRecord.revokedAt) {
      throw new AppError(401, 'API key is invalid or revoked', 'INVALID_API_KEY');
    }

    if (keyRecord.expiresAt && keyRecord.expiresAt <= new Date()) {
      throw new AppError(401, 'API key has expired', 'API_KEY_EXPIRED');
    }

    // Non-blocking lastUsedAt update
    prisma.apiKey
      .update({
        where: { id: keyRecord.id },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => {});

    req.apiAuth = {
      apiKey: keyRecord,
      organizationId: keyRecord.organizationId,
      organization: keyRecord.organization,
      scopes: keyRecord.scopes || [],
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Verifies the authenticated API key carries the required scope.
 */
export function requireApiScope(requiredScope) {
  return (req, _res, next) => {
    if (!req.apiAuth) {
      return next(new AppError(401, 'API key authentication required', 'API_KEY_REQUIRED'));
    }
    if (!req.apiAuth.scopes.includes(requiredScope)) {
      return next(
        new AppError(
          403,
          `API key is missing required scope: ${requiredScope}`,
          'INSUFFICIENT_API_SCOPE'
        )
      );
    }
    next();
  };
}
