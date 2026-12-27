import { AuditActorType } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import { randomTokenHex, sha256Hex } from '../utils/crypto.js';
import { appendAuditEvent } from './auditService.js';

export const ALLOWED_API_SCOPES = ['documents:read', 'documents:write', 'webhooks:manage'];

/**
 * Lists non-sensitive metadata for organization API keys.
 */
export async function listApiKeys(organizationId) {
  return prisma.apiKey.findMany({
    where: { organizationId },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      scopes: true,
      lastUsedAt: true,
      expiresAt: true,
      revokedAt: true,
      createdAt: true,
      createdBy: { select: { id: true, fullName: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Creates a scoped API key, returning the plaintext key once while storing only its SHA-256 hash.
 */
export async function createApiKey({
  organizationId,
  userId,
  actorLabel,
  name,
  scopes,
  expiresAt = null,
  ipAddress = null,
  userAgent = null,
}) {
  const prefixSuffix = randomTokenHex(4);
  const secretPart = randomTokenHex(24);
  const rawKey = `esig_live_${prefixSuffix}_${secretPart}`;
  const keyPrefix = rawKey.slice(0, 18);
  const keyHash = sha256Hex(rawKey);

  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.apiKey.create({
      data: {
        organizationId,
        createdById: userId,
        name,
        keyPrefix,
        keyHash,
        scopes,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        scopes: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    await appendAuditEvent(tx, {
      organizationId,
      actorType: AuditActorType.USER,
      actorId: userId,
      actorLabel,
      eventType: 'api_key.created',
      ipAddress,
      userAgent,
      metadataJson: { keyPrefix, scopes, name },
    });

    return created;
  });

  return { rawKey, record };
}

/**
 * Revokes an organization API key (tenant-isolated).
 */
export async function revokeApiKey({
  organizationId,
  userId,
  actorLabel,
  keyId,
  ipAddress = null,
  userAgent = null,
}) {
  const existing = await prisma.apiKey.findFirst({
    where: { id: keyId, organizationId },
  });

  if (!existing) {
    throw new AppError(404, 'API key not found', 'API_KEY_NOT_FOUND');
  }

  if (existing.revokedAt) {
    return existing;
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.apiKey.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
      select: { id: true, name: true, keyPrefix: true, revokedAt: true },
    });

    await appendAuditEvent(tx, {
      organizationId,
      actorType: AuditActorType.USER,
      actorId: userId,
      actorLabel,
      eventType: 'api_key.revoked',
      ipAddress,
      userAgent,
      metadataJson: { keyPrefix: existing.keyPrefix },
    });

    return updated;
  });
}
