import crypto from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';

const STRIPPED_META_KEYS = new Set([
  'token',
  'rawtoken',
  'otp',
  'code',
  'password',
  'secret',
  'dataurl',
  'signingsecret',
]);

function sanitizeMetadata(meta) {
  if (meta === null || meta === undefined) return null;
  if (typeof meta !== 'object') return meta;
  if (Array.isArray(meta)) return meta.map(sanitizeMetadata);
  const clean = {};
  for (const [key, val] of Object.entries(meta)) {
    if (STRIPPED_META_KEYS.has(key.toLowerCase())) continue;
    clean[key] = sanitizeMetadata(val);
  }
  return clean;
}

function sortKeysCanonical(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(sortKeysCanonical);
  if (typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      const val = value[key];
      if (val !== undefined) {
        sorted[key] = sortKeysCanonical(val);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Computes a deterministic SHA-256 event hash chaining the prior event hash and canonical event fields.
 */
export function computeAuditEventHash({
  organizationId,
  documentId,
  recipientId,
  actorType,
  actorId,
  actorLabel,
  eventType,
  documentSha256,
  metadataJson,
  prevEventHash,
  createdAtIso,
}) {
  const canonical = JSON.stringify({
    organizationId,
    documentId: documentId || null,
    recipientId: recipientId || null,
    actorType,
    actorId: actorId || null,
    actorLabel: actorLabel || null,
    eventType,
    documentSha256: documentSha256 || null,
    metadataJson: sortKeysCanonical(metadataJson),
    prevEventHash: prevEventHash || null,
    createdAtIso,
  });

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Appends an immutable, hash-chained audit event inside the caller's Prisma transaction or client.
 */
export async function appendAuditEvent(
  db,
  {
    organizationId,
    documentId = null,
    recipientId = null,
    actorType,
    actorId = null,
    actorLabel = null,
    eventType,
    ipAddress = null,
    userAgent = null,
    documentSha256 = null,
    metadataJson = null,
  }
) {
  const cleanMeta = sanitizeMetadata(metadataJson);
  let createdAt = new Date();

  const lastEvent = await db.auditEvent.findFirst({
    where: documentId ? { organizationId, documentId } : { organizationId, documentId: null },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { eventHash: true, createdAt: true },
  });

  if (lastEvent && createdAt.getTime() <= lastEvent.createdAt.getTime()) {
    createdAt = new Date(lastEvent.createdAt.getTime() + 1);
  }

  const prevEventHash = lastEvent?.eventHash || null;
  const eventHash = computeAuditEventHash({
    organizationId,
    documentId,
    recipientId,
    actorType,
    actorId,
    actorLabel,
    eventType,
    documentSha256,
    metadataJson: cleanMeta,
    prevEventHash,
    createdAtIso: createdAt.toISOString(),
  });

  return db.auditEvent.create({
    data: {
      organizationId,
      documentId,
      recipientId,
      actorType,
      actorId,
      actorLabel,
      eventType,
      ipAddress: ipAddress || null,
      userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
      documentSha256: documentSha256 || null,
      metadataJson: cleanMeta,
      prevEventHash,
      eventHash,
      createdAt,
    },
  });
}

/**
 * Verifies the cryptographic SHA-256 hash chain for an ordered list of audit events.
 */
export function verifyAuditChain(events) {
  let expectedPrev = null;

  for (const ev of events) {
    if (ev.prevEventHash !== expectedPrev) {
      return { valid: false, checkedCount: events.length, brokenEventId: ev.id };
    }

    const recomputed = computeAuditEventHash({
      organizationId: ev.organizationId,
      documentId: ev.documentId,
      recipientId: ev.recipientId,
      actorType: ev.actorType,
      actorId: ev.actorId,
      actorLabel: ev.actorLabel,
      eventType: ev.eventType,
      documentSha256: ev.documentSha256,
      metadataJson: ev.metadataJson,
      prevEventHash: ev.prevEventHash,
      createdAtIso: new Date(ev.createdAt).toISOString(),
    });

    if (recomputed !== ev.eventHash) {
      return { valid: false, checkedCount: events.length, brokenEventId: ev.id };
    }

    expectedPrev = ev.eventHash;
  }

  return { valid: true, checkedCount: events.length, brokenEventId: null };
}

/**
 * Returns the tenant-isolated audit history, integrity verification result, and certificate metadata.
 */
export async function getDocumentAuditTrail({ organizationId, documentId }) {
  const doc = await prisma.document.findFirst({
    where: { id: documentId, organizationId },
    include: {
      completionCertificate: true,
    },
  });

  if (!doc) {
    throw new AppError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const events = await prisma.auditEvent.findMany({
    where: { organizationId, documentId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  const integrity = verifyAuditChain(events);

  return {
    documentId: doc.id,
    documentStatus: doc.status,
    integrity,
    certificate: doc.completionCertificate,
    events,
  };
}
