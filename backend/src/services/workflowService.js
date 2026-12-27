import { AuditActorType, DocumentFileType, DocumentStatus, RecipientStatus, SigningMode } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';
import { randomTokenHex, sha256Hex } from '../utils/crypto.js';
import { enqueueNotification } from '../queues/workerManager.js';
import { appendAuditEvent } from './auditService.js';
import { assertAndConsumeDocumentQuota } from './billingService.js';
import { emitWebhookEvent } from './webhookService.js';

const DEFAULT_EXPIRY_HOURS = 168; // 7 days

function buildSigningUrl(rawToken) {
  return `${env.FRONTEND_URL.replace(/\/+$/, '')}/sign/${rawToken}`;
}

function resolveDefaultPlacement(templateSchema, index) {
  const sigFields = Array.isArray(templateSchema)
    ? templateSchema.filter((f) => f.type === 'signature' && f.rect)
    : [];

  if (sigFields[index]) {
    const f = sigFields[index];
    return {
      page: f.page || 1,
      x: f.rect.x,
      y: f.rect.y,
      width: f.rect.width,
      height: f.rect.height,
      fieldName: f.name,
    };
  }

  const col = index % 2;
  const row = Math.floor(index / 2);
  return {
    page: 1,
    x: col === 0 ? 40 : 320,
    y: Math.max(40, 140 - row * 75),
    width: 220,
    height: 55,
  };
}

/**
 * Configures signing mode, optional expiry, and recipients on a DRAFT document.
 */
export async function configureDocumentWorkflow({
  organizationId,
  documentId,
  signingMode,
  expiresAt,
  recipients,
}) {
  const doc = await prisma.document.findFirst({
    where: { id: documentId, organizationId },
    include: {
      template: { select: { fieldSchemaJson: true } },
    },
  });

  if (!doc) {
    throw new AppError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  if (doc.status !== DocumentStatus.DRAFT) {
    throw new AppError(
      409,
      'Workflow and recipients can only be modified while document is in DRAFT status',
      'DOCUMENT_LOCKED'
    );
  }

  const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
  if (parsedExpiry && parsedExpiry <= new Date()) {
    throw new AppError(422, 'Document expiry timestamp must be in the future', 'INVALID_EXPIRY');
  }

  const emailSet = new Set();
  for (const r of recipients) {
    if (emailSet.has(r.email)) {
      throw new AppError(409, `Duplicate recipient email: ${r.email}`, 'DUPLICATE_RECIPIENT');
    }
    emailSet.add(r.email);
  }

  const templateSchema = doc.template?.fieldSchemaJson || [];

  return prisma.$transaction(async (tx) => {
    await tx.recipient.deleteMany({
      where: { documentId: doc.id, organizationId },
    });

    await tx.document.update({
      where: { id: doc.id },
      data: {
        signingMode,
        ...(parsedExpiry ? { expiresAt: parsedExpiry } : {}),
      },
    });

    for (let i = 0; i < recipients.length; i += 1) {
      const r = recipients[i];
      const placementJson =
        r.placementJson || resolveDefaultPlacement(templateSchema, i);

      await tx.recipient.create({
        data: {
          organizationId,
          documentId: doc.id,
          name: r.name,
          email: r.email,
          phone: r.phone || null,
          roleLabel: r.roleLabel || 'Signer',
          signingOrder: signingMode === SigningMode.PARALLEL ? 1 : r.signingOrder,
          authMethod: r.authMethod,
          signatureMethod: r.signatureMethod,
          placementJson,
          status: RecipientStatus.PENDING,
        },
      });
    }

    return tx.document.findUnique({
      where: { id: doc.id },
      include: {
        files: true,
        recipients: { orderBy: { signingOrder: 'asc' } },
      },
    });
  });
}

/**
 * Transitions a DRAFT document to SENT, issues cryptographic SigningTokens for eligible signers,
 * and dispatches email notifications via BullMQ after transaction commit.
 */
export async function sendDocumentForSigning({
  organizationId,
  documentId,
  expiresInHours = DEFAULT_EXPIRY_HOURS,
  actorUserId = null,
  actorLabel = null,
  ipAddress = null,
  userAgent = null,
}) {
  const notificationsToQueue = [];

  const updatedDoc = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${documentId}::uuid FOR UPDATE`;

    const doc = await tx.document.findFirst({
      where: { id: documentId, organizationId },
      include: {
        organization: { select: { name: true } },
        files: { select: { fileType: true, sha256Hash: true } },
        recipients: { orderBy: { signingOrder: 'asc' } },
      },
    });

    if (!doc) {
      throw new AppError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
    }

    if (doc.status !== DocumentStatus.DRAFT) {
      throw new AppError(409, `Document cannot be sent from ${doc.status} state`, 'INVALID_STATE');
    }

    if (doc.recipients.length === 0) {
      throw new AppError(422, 'Add at least one recipient before sending', 'RECIPIENTS_REQUIRED');
    }

    await assertAndConsumeDocumentQuota(tx, organizationId);

    const now = new Date();
    const effectiveExpiry =
      doc.expiresAt && doc.expiresAt > now
        ? doc.expiresAt
        : new Date(now.getTime() + expiresInHours * 60 * 60 * 1000);

    const firstOrder = Math.min(...doc.recipients.map((r) => r.signingOrder));

    await tx.document.update({
      where: { id: doc.id },
      data: {
        status: DocumentStatus.SENT,
        sentAt: now,
        expiresAt: effectiveExpiry,
        currentSigningOrder: firstOrder,
      },
    });

    const eligibleRecipients =
      doc.signingMode === SigningMode.PARALLEL
        ? doc.recipients
        : doc.recipients.filter((r) => r.signingOrder === firstOrder);

    for (const recipient of eligibleRecipients) {
      const rawToken = randomTokenHex(32);
      const tokenHash = sha256Hex(rawToken);

      await tx.signingToken.create({
        data: {
          organizationId,
          documentId: doc.id,
          recipientId: recipient.id,
          tokenHash,
          expiresAt: effectiveExpiry,
        },
      });

      await tx.recipient.update({
        where: { id: recipient.id },
        data: {
          status: RecipientStatus.SENT,
          notifiedAt: now,
        },
      });

      notificationsToQueue.push({
        to: recipient.email,
        recipientName: recipient.name,
        organizationName: doc.organization.name,
        documentTitle: doc.title,
        signingUrl: buildSigningUrl(rawToken),
        expiresAt: effectiveExpiry.toISOString(),
        customMessage: doc.message || '',
      });
    }

    const activeFile =
      doc.files.find((f) => f.fileType === DocumentFileType.PREPARED) ||
      doc.files.find((f) => f.fileType === DocumentFileType.ORIGINAL);

    await appendAuditEvent(tx, {
      organizationId,
      documentId: doc.id,
      actorType: actorUserId ? AuditActorType.USER : AuditActorType.SYSTEM,
      actorId: actorUserId,
      actorLabel,
      eventType: 'document.sent',
      ipAddress,
      userAgent,
      documentSha256: activeFile?.sha256Hash || null,
      metadataJson: {
        signingMode: doc.signingMode,
        totalRecipients: doc.recipients.length,
        invitedRecipients: eligibleRecipients.map((r) => r.email),
        expiresAt: effectiveExpiry.toISOString(),
      },
    });

    return tx.document.findUnique({
      where: { id: doc.id },
      include: {
        files: true,
        recipients: { orderBy: { signingOrder: 'asc' } },
      },
    });
  });

  for (const jobPayload of notificationsToQueue) {
    await enqueueNotification('SEND_SIGNING_INVITE', jobPayload);
  }

  await emitWebhookEvent({
    organizationId,
    documentId: updatedDoc.id,
    eventType: 'document.sent',
    data: {
      title: updatedDoc.title,
      status: updatedDoc.status,
      signingMode: updatedDoc.signingMode,
      expiresAt: updatedDoc.expiresAt,
    },
  }).catch(() => {});

  return updatedDoc;
}

/**
 * Issues a fresh signing token and sends a reminder email for an active recipient.
 */
export async function remindRecipient({
  organizationId,
  documentId,
  recipientId,
  actorUserId = null,
  actorLabel = null,
  ipAddress = null,
  userAgent = null,
}) {
  let notificationPayload = null;

  const updatedRecipient = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${documentId}::uuid FOR UPDATE`;

    const doc = await tx.document.findFirst({
      where: { id: documentId, organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!doc) {
      throw new AppError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
    }

    if (![DocumentStatus.SENT, DocumentStatus.IN_PROGRESS].includes(doc.status)) {
      throw new AppError(409, 'Reminders can only be sent for active documents', 'INVALID_STATE');
    }

    if (doc.expiresAt && doc.expiresAt <= new Date()) {
      throw new AppError(410, 'Document has expired', 'DOCUMENT_EXPIRED');
    }

    const recipient = await tx.recipient.findFirst({
      where: { id: recipientId, documentId, organizationId },
    });
    if (!recipient) {
      throw new AppError(404, 'Recipient not found', 'RECIPIENT_NOT_FOUND');
    }

    if (![RecipientStatus.SENT, RecipientStatus.VIEWED].includes(recipient.status)) {
      throw new AppError(
        409,
        `Cannot remind recipient in ${recipient.status} status`,
        'RECIPIENT_NOT_ELIGIBLE'
      );
    }

    const now = new Date();
    const tokenExpiry =
      doc.expiresAt && doc.expiresAt > now
        ? doc.expiresAt
        : new Date(now.getTime() + DEFAULT_EXPIRY_HOURS * 60 * 60 * 1000);

    await tx.signingToken.updateMany({
      where: { recipientId: recipient.id, revokedAt: null, consumedAt: null },
      data: { revokedAt: now },
    });

    const rawToken = randomTokenHex(32);
    await tx.signingToken.create({
      data: {
        organizationId,
        documentId: doc.id,
        recipientId: recipient.id,
        tokenHash: sha256Hex(rawToken),
        expiresAt: tokenExpiry,
      },
    });

    notificationPayload = {
      to: recipient.email,
      recipientName: recipient.name,
      organizationName: doc.organization.name,
      documentTitle: doc.title,
      signingUrl: buildSigningUrl(rawToken),
      expiresAt: tokenExpiry.toISOString(),
      customMessage: doc.message || '',
    };

    await appendAuditEvent(tx, {
      organizationId,
      documentId: doc.id,
      recipientId: recipient.id,
      actorType: actorUserId ? AuditActorType.USER : AuditActorType.SYSTEM,
      actorId: actorUserId,
      actorLabel,
      eventType: 'recipient.reminded',
      ipAddress,
      userAgent,
      metadataJson: { recipientEmail: recipient.email },
    });

    return tx.recipient.update({
      where: { id: recipient.id },
      data: {
        reminderCount: { increment: 1 },
        lastReminderAt: now,
      },
    });
  });

  if (notificationPayload) {
    await enqueueNotification('SEND_REMINDER', notificationPayload);
  }

  return updatedRecipient;
}

/**
 * Transitions overdue active documents and pending recipients to EXPIRED and revokes tokens.
 */
export async function expireOverdueDocuments(now = new Date()) {
  const overdueDocs = await prisma.document.findMany({
    where: {
      status: {
        in: [DocumentStatus.SENT, DocumentStatus.IN_PROGRESS, DocumentStatus.PENDING_PROVIDER],
      },
      expiresAt: { lte: now },
    },
    select: { id: true, organizationId: true },
  });

  if (overdueDocs.length === 0) return 0;

  const docIds = overdueDocs.map((d) => d.id);

  await prisma.$transaction(async (tx) => {
    await tx.document.updateMany({
      where: {
        id: { in: docIds },
        status: {
          in: [DocumentStatus.SENT, DocumentStatus.IN_PROGRESS, DocumentStatus.PENDING_PROVIDER],
        },
      },
      data: { status: DocumentStatus.EXPIRED },
    });

    await tx.recipient.updateMany({
      where: {
        documentId: { in: docIds },
        status: { in: [RecipientStatus.PENDING, RecipientStatus.SENT, RecipientStatus.VIEWED] },
      },
      data: { status: RecipientStatus.EXPIRED },
    });

    await tx.signingToken.updateMany({
      where: {
        documentId: { in: docIds },
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    for (const d of overdueDocs) {
      await appendAuditEvent(tx, {
        organizationId: d.organizationId,
        documentId: d.id,
        actorType: AuditActorType.SYSTEM,
        actorLabel: 'ExpirySweepWorker',
        eventType: 'document.expired',
        metadataJson: { expiredAt: now.toISOString() },
      });
    }
  });

  for (const d of overdueDocs) {
    await emitWebhookEvent({
      organizationId: d.organizationId,
      documentId: d.id,
      eventType: 'document.expired',
      data: { expiredAt: now.toISOString() },
    }).catch(() => {});
  }

  return docIds.length;
}
