import crypto from 'node:crypto';
import {
  AuditActorType,
  DocumentFileType,
  DocumentStatus,
  RecipientStatus,
  SignatureMethod,
  SignerAuthMethod,
  SigningMode,
} from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';
import { randomTokenHex, sha256Hex } from '../utils/crypto.js';
import { storageAdapter } from '../adapters/storageAdapter.js';
import { finalizeSignedPdf, parsePngDataUrl } from './pdfService.js';
import { enqueueNotification } from '../queues/workerManager.js';
import { expireOverdueDocuments } from './workflowService.js';
import { appendAuditEvent } from './auditService.js';
import { generateCompletionCertificate } from './certificateService.js';
import { emitWebhookEvent } from './webhookService.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 20 * 1000;

function requiresOtp(authMethod) {
  return (
    authMethod === SignerAuthMethod.SMS_OTP ||
    authMethod === SignerAuthMethod.MAGIC_LINK_AND_OTP
  );
}

function maskEmail(email) {
  const [local, domain] = String(email).split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

function maskPhone(phone) {
  if (!phone) return null;
  return `***${phone.slice(-4)}`;
}

function hashOtpCode(code) {
  return crypto.createHmac('sha256', env.OTP_HMAC_SECRET).update(String(code)).digest('hex');
}

function buildSigningUrl(rawToken) {
  return `${env.FRONTEND_URL.replace(/\/+$/, '')}/sign/${rawToken}`;
}

/**
 * Inspects a magic signing token without consuming it (safe against email prefetch scanners).
 */
export async function inspectMagicLink(rawToken) {
  await expireOverdueDocuments();

  const tokenHash = sha256Hex(rawToken);
  const tokenRecord = await prisma.signingToken.findUnique({
    where: { tokenHash },
    include: {
      document: {
        include: {
          organization: { select: { name: true } },
        },
      },
      recipient: true,
    },
  });

  if (!tokenRecord) {
    throw new AppError(404, 'Signing link is invalid', 'INVALID_SIGNING_LINK');
  }

  const { document, recipient } = tokenRecord;
  const now = new Date();

  if (document.status === DocumentStatus.EXPIRED || tokenRecord.expiresAt <= now) {
    throw new AppError(410, 'This signing link has expired', 'SIGNING_LINK_EXPIRED');
  }

  if (document.status === DocumentStatus.DECLINED) {
    throw new AppError(410, 'This document was declined and is no longer active', 'DOCUMENT_DECLINED');
  }

  if (tokenRecord.revokedAt) {
    throw new AppError(410, 'This signing link has been revoked or superseded', 'SIGNING_LINK_REVOKED');
  }

  if (tokenRecord.consumedAt) {
    throw new AppError(
      409,
      'This single-use link was already verified. Continue in your active session or request a new reminder link.',
      'SIGNING_LINK_CONSUMED'
    );
  }

  const isEligibleOrder =
    document.signingMode === SigningMode.PARALLEL ||
    recipient.signingOrder === document.currentSigningOrder;

  return {
    document: {
      id: document.id,
      title: document.title,
      message: document.message,
      status: document.status,
      signingMode: document.signingMode,
      expiresAt: document.expiresAt,
      organizationName: document.organization.name,
    },
    recipient: {
      id: recipient.id,
      name: recipient.name,
      emailMasked: maskEmail(recipient.email),
      phoneMasked: maskPhone(recipient.phone),
      roleLabel: recipient.roleLabel,
      signingOrder: recipient.signingOrder,
      authMethod: recipient.authMethod,
      signatureMethod: recipient.signatureMethod,
      status: recipient.status,
      requiresOtp: requiresOtp(recipient.authMethod),
      isEligibleToSign:
        isEligibleOrder &&
        [RecipientStatus.SENT, RecipientStatus.VIEWED].includes(recipient.status),
    },
  };
}

/**
 * Consumes a single-use magic link upon explicit POST confirmation and issues signer session claims.
 */
export async function verifyMagicLinkAndCreateSession(
  rawToken,
  { ipAddress = null, userAgent = null } = {}
) {
  await expireOverdueDocuments();

  const tokenHash = sha256Hex(rawToken);
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    const tokenRecord = await tx.signingToken.findUnique({
      where: { tokenHash },
      include: {
        document: true,
        recipient: true,
      },
    });

    if (!tokenRecord) {
      throw new AppError(404, 'Signing link is invalid', 'INVALID_SIGNING_LINK');
    }

    await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${tokenRecord.documentId}::uuid FOR UPDATE`;

    if (tokenRecord.revokedAt) {
      throw new AppError(410, 'Signing link has been revoked', 'SIGNING_LINK_REVOKED');
    }

    if (tokenRecord.consumedAt) {
      throw new AppError(409, 'Signing link has already been used', 'SIGNING_LINK_CONSUMED');
    }

    if (tokenRecord.expiresAt <= now || tokenRecord.document.status === DocumentStatus.EXPIRED) {
      throw new AppError(410, 'Signing link has expired', 'SIGNING_LINK_EXPIRED');
    }

    if (tokenRecord.document.status === DocumentStatus.DECLINED) {
      throw new AppError(410, 'Document was declined', 'DOCUMENT_DECLINED');
    }

    if (tokenRecord.document.status === DocumentStatus.COMPLETED) {
      throw new AppError(409, 'Document is already completed', 'DOCUMENT_COMPLETED');
    }

    if (
      tokenRecord.document.signingMode === SigningMode.SEQUENTIAL &&
      tokenRecord.recipient.signingOrder !== tokenRecord.document.currentSigningOrder
    ) {
      throw new AppError(
        409,
        'Waiting on an earlier signer to complete before your turn',
        'SEQUENTIAL_ORDER_LOCKED'
      );
    }

    if (![RecipientStatus.SENT, RecipientStatus.VIEWED].includes(tokenRecord.recipient.status)) {
      throw new AppError(409, 'Recipient is no longer eligible to sign', 'RECIPIENT_NOT_ELIGIBLE');
    }

    await tx.signingToken.update({
      where: { id: tokenRecord.id },
      data: {
        firstUsedAt: tokenRecord.firstUsedAt || now,
        consumedAt: now,
      },
    });

    if (tokenRecord.recipient.status === RecipientStatus.SENT) {
      await tx.recipient.update({
        where: { id: tokenRecord.recipient.id },
        data: {
          status: RecipientStatus.VIEWED,
          viewedAt: now,
        },
      });
    }

    if (tokenRecord.document.status === DocumentStatus.SENT) {
      await tx.document.update({
        where: { id: tokenRecord.document.id },
        data: { status: DocumentStatus.IN_PROGRESS },
      });
    }

    await appendAuditEvent(tx, {
      organizationId: tokenRecord.organizationId,
      documentId: tokenRecord.document.id,
      recipientId: tokenRecord.recipient.id,
      actorType: AuditActorType.RECIPIENT,
      actorId: tokenRecord.recipient.id,
      actorLabel: tokenRecord.recipient.email,
      eventType: 'recipient.authenticated',
      ipAddress,
      userAgent,
      metadataJson: { authMethod: 'MAGIC_LINK' },
    });

    await appendAuditEvent(tx, {
      organizationId: tokenRecord.organizationId,
      documentId: tokenRecord.document.id,
      recipientId: tokenRecord.recipient.id,
      actorType: AuditActorType.RECIPIENT,
      actorId: tokenRecord.recipient.id,
      actorLabel: tokenRecord.recipient.email,
      eventType: 'document.viewed',
      ipAddress,
      userAgent,
    });

    return {
      recipientId: tokenRecord.recipient.id,
      documentId: tokenRecord.document.id,
      organizationId: tokenRecord.organizationId,
      authMethod: tokenRecord.recipient.authMethod,
      linkVerified: true,
      otpVerified: !requiresOtp(tokenRecord.recipient.authMethod),
    };
  });

  const state = await getSignerSessionState(result);

  await emitWebhookEvent({
    organizationId: result.organizationId,
    documentId: result.documentId,
    eventType: 'document.viewed',
    data: {
      recipientId: result.recipientId,
      recipientName: state.recipient.name,
    },
  }).catch(() => {});

  return { sessionClaims: result, state };
}

/**
 * Returns the live signer session state for the Signer Portal UI.
 */
export async function getSignerSessionState(signerSession) {
  await expireOverdueDocuments();

  const recipient = await prisma.recipient.findFirst({
    where: {
      id: signerSession.recipientId,
      documentId: signerSession.documentId,
      organizationId: signerSession.organizationId,
    },
    include: {
      document: {
        include: {
          organization: { select: { name: true } },
          files: { select: { fileType: true, fileName: true, sha256Hash: true } },
        },
      },
      signatureRecord: {
        select: { id: true, method: true, signedAt: true },
      },
    },
  });

  if (!recipient) {
    throw new AppError(404, 'Signing session not found', 'NOT_FOUND');
  }

  const otpRequired = requiresOtp(recipient.authMethod);
  const otpVerified = !otpRequired || Boolean(signerSession.otpVerified);

  return {
    document: {
      id: recipient.document.id,
      title: recipient.document.title,
      message: recipient.document.message,
      status: recipient.document.status,
      signingMode: recipient.document.signingMode,
      expiresAt: recipient.document.expiresAt,
      completedAt: recipient.document.completedAt,
      organizationName: recipient.document.organization.name,
      hasCompletedPdf: recipient.document.files.some(
        (f) => f.fileType === DocumentFileType.COMPLETED
      ),
    },
    recipient: {
      id: recipient.id,
      name: recipient.name,
      emailMasked: maskEmail(recipient.email),
      phoneMasked: maskPhone(recipient.phone),
      roleLabel: recipient.roleLabel,
      signingOrder: recipient.signingOrder,
      authMethod: recipient.authMethod,
      signatureMethod: recipient.signatureMethod,
      status: recipient.status,
      otpRequired,
      otpVerified,
      signedAt: recipient.signedAt,
    },
  };
}

/**
 * Creates a rate-limited 6-digit OTP challenge and dispatches it via SmsAdapter.
 */
export async function requestSignerOtp(signerSession) {
  const recipient = await prisma.recipient.findFirst({
    where: {
      id: signerSession.recipientId,
      documentId: signerSession.documentId,
      organizationId: signerSession.organizationId,
    },
    include: {
      document: { select: { title: true, status: true, expiresAt: true } },
    },
  });

  if (!recipient) {
    throw new AppError(404, 'Recipient not found', 'NOT_FOUND');
  }

  if (!recipient.phone) {
    throw new AppError(422, 'No phone number registered for this recipient', 'PHONE_REQUIRED');
  }

  if (![RecipientStatus.SENT, RecipientStatus.VIEWED].includes(recipient.status)) {
    throw new AppError(409, 'Recipient cannot request OTP in current status', 'INVALID_STATE');
  }

  const latest = await prisma.otpChallenge.findFirst({
    where: { recipientId: recipient.id },
    orderBy: { createdAt: 'desc' },
  });

  if (
    latest &&
    !latest.verifiedAt &&
    Date.now() - latest.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS &&
    env.NODE_ENV !== 'test'
  ) {
    throw new AppError(429, 'Please wait before requesting another OTP code', 'OTP_COOLDOWN');
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const otpHash = hashOtpCode(code);

  await prisma.otpChallenge.create({
    data: {
      organizationId: recipient.organizationId,
      documentId: recipient.documentId,
      recipientId: recipient.id,
      phone: recipient.phone,
      otpHash,
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    },
  });

  await enqueueNotification('SEND_OTP_SMS', {
    phone: recipient.phone,
    code,
    recipientName: recipient.name,
    documentTitle: recipient.document.title,
  });

  return {
    sent: true,
    phoneMasked: maskPhone(recipient.phone),
    expiresInSeconds: OTP_TTL_MS / 1000,
    smsDriver: env.SMS_DRIVER,
    ...(env.NODE_ENV === 'test' ? { _testOtp: code } : {}),
  };
}

/**
 * Verifies a 6-digit OTP code with strict attempt limits and timing-safe comparison.
 */
export async function verifySignerOtp(
  signerSession,
  code,
  { ipAddress = null, userAgent = null } = {}
) {
  const challenge = await prisma.otpChallenge.findFirst({
    where: {
      recipientId: signerSession.recipientId,
      documentId: signerSession.documentId,
      organizationId: signerSession.organizationId,
      verifiedAt: null,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!challenge) {
    throw new AppError(400, 'No active OTP challenge found. Request a new code.', 'OTP_NOT_FOUND');
  }

  if (challenge.expiresAt <= new Date()) {
    throw new AppError(410, 'OTP code has expired. Request a new code.', 'OTP_EXPIRED');
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    throw new AppError(
      429,
      'Maximum OTP verification attempts exceeded. Request a new code.',
      'OTP_ATTEMPTS_EXCEEDED'
    );
  }

  const expectedHash = Buffer.from(challenge.otpHash, 'hex');
  const providedHash = Buffer.from(hashOtpCode(code), 'hex');
  const matches =
    expectedHash.length === providedHash.length &&
    crypto.timingSafeEqual(expectedHash, providedHash);

  if (!matches) {
    const updated = await prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    const remaining = Math.max(0, updated.maxAttempts - updated.attempts);
    throw new AppError(
      remaining === 0 ? 429 : 401,
      remaining === 0
        ? 'Maximum OTP verification attempts exceeded. Request a new code.'
        : `Invalid OTP code. ${remaining} attempt(s) remaining.`,
      remaining === 0 ? 'OTP_ATTEMPTS_EXCEEDED' : 'INVALID_OTP'
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${signerSession.documentId}::uuid FOR UPDATE`;

    await tx.otpChallenge.update({
      where: { id: challenge.id },
      data: { verifiedAt: new Date() },
    });

    const recipient = await tx.recipient.findUnique({
      where: { id: signerSession.recipientId },
      select: { email: true },
    });

    await appendAuditEvent(tx, {
      organizationId: signerSession.organizationId,
      documentId: signerSession.documentId,
      recipientId: signerSession.recipientId,
      actorType: AuditActorType.RECIPIENT,
      actorId: signerSession.recipientId,
      actorLabel: recipient?.email || null,
      eventType: 'recipient.otp_verified',
      ipAddress,
      userAgent,
      metadataJson: { phoneLast4: challenge.phone.slice(-4) },
    });
  });

  const nextClaims = {
    recipientId: signerSession.recipientId,
    documentId: signerSession.documentId,
    organizationId: signerSession.organizationId,
    linkVerified: true,
    otpVerified: true,
  };

  const state = await getSignerSessionState(nextClaims);
  return { sessionClaims: nextClaims, state };
}

/**
 * Streams the active PDF for an authenticated & OTP-verified signer session.
 */
export async function getSignerDocumentPdf(signerSession) {
  const state = await getSignerSessionState(signerSession);

  if (state.recipient.otpRequired && !state.recipient.otpVerified) {
    throw new AppError(403, 'Complete SMS OTP verification before viewing the document', 'OTP_REQUIRED');
  }

  const files = await prisma.documentFile.findMany({
    where: {
      documentId: signerSession.documentId,
      organizationId: signerSession.organizationId,
    },
  });

  const preferredOrder = [
    DocumentFileType.COMPLETED,
    DocumentFileType.PREPARED,
    DocumentFileType.ORIGINAL,
  ];
  const chosen = preferredOrder
    .map((ft) => files.find((f) => f.fileType === ft))
    .find(Boolean);

  if (!chosen) {
    throw new AppError(404, 'Document PDF not found', 'FILE_NOT_FOUND');
  }

  const buffer = await storageAdapter.getObjectBuffer(chosen.storageKey);
  return { docFile: chosen, buffer };
}

/**
 * Transactionally records a drawn/typed signature, advances sequential workflows,
 * and flattens the COMPLETED PDF when all required recipients have signed.
 */
export async function submitSignerSignature({
  signerSession,
  method,
  dataUrl,
  typedText,
  fontFamily,
  ipAddress,
  userAgent,
}) {
  await expireOverdueDocuments();

  let pngBuffer = null;
  let signatureSha256;
  const sigStorageKey =
    method === SignatureMethod.DRAWN
      ? `docs/${signerSession.organizationId}/${signerSession.documentId}/sig-${signerSession.recipientId}.png`
      : null;

  if (method === SignatureMethod.DRAWN) {
    pngBuffer = parsePngDataUrl(dataUrl);
    signatureSha256 = sha256Hex(pngBuffer);
    await storageAdapter.putObject({
      key: sigStorageKey,
      buffer: pngBuffer,
      contentType: 'image/png',
    });
  } else {
    signatureSha256 = sha256Hex(`${fontFamily}:${typedText}`);
  }

  const notificationsToQueue = [];
  let completedFileKeyToCleanupOnFailure = null;
  let certificateKeyToCleanupOnFailure = null;

  try {
    const txResult = await prisma.$transaction(async (tx) => {
      // Lock the document row to serialize concurrent signers safely
      await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${signerSession.documentId}::uuid FOR UPDATE`;

      const doc = await tx.document.findFirst({
        where: {
          id: signerSession.documentId,
          organizationId: signerSession.organizationId,
        },
        include: {
          organization: { select: { name: true } },
          files: true,
          recipients: { orderBy: { signingOrder: 'asc' } },
        },
      });

      if (!doc) {
        throw new AppError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
      }

      const now = new Date();
      if (doc.status === DocumentStatus.EXPIRED || (doc.expiresAt && doc.expiresAt <= now)) {
        throw new AppError(410, 'Document has expired', 'DOCUMENT_EXPIRED');
      }
      if (doc.status === DocumentStatus.DECLINED) {
        throw new AppError(410, 'Document has been declined', 'DOCUMENT_DECLINED');
      }
      if (doc.status === DocumentStatus.COMPLETED) {
        throw new AppError(409, 'Document is already completed', 'DOCUMENT_COMPLETED');
      }

      const recipient = doc.recipients.find((r) => r.id === signerSession.recipientId);
      if (!recipient) {
        throw new AppError(404, 'Recipient not found', 'RECIPIENT_NOT_FOUND');
      }

      if (recipient.signatureMethod === SignatureMethod.AADHAAR_ESIGN) {
        throw new AppError(
          422,
          'This recipient requires provider-backed Aadhaar eSign and cannot be completed with a drawn/typed signature',
          'AADHAAR_ESIGN_REQUIRED'
        );
      }

      if (requiresOtp(recipient.authMethod) && !signerSession.otpVerified) {
        throw new AppError(403, 'SMS OTP verification must be completed before signing', 'OTP_REQUIRED');
      }

      if (recipient.status === RecipientStatus.SIGNED) {
        throw new AppError(409, 'You have already signed this document', 'ALREADY_SIGNED');
      }

      if (![RecipientStatus.SENT, RecipientStatus.VIEWED].includes(recipient.status)) {
        throw new AppError(409, 'Recipient is not eligible to sign yet', 'RECIPIENT_NOT_ELIGIBLE');
      }

      if (
        doc.signingMode === SigningMode.SEQUENTIAL &&
        recipient.signingOrder !== doc.currentSigningOrder
      ) {
        throw new AppError(
          409,
          'Cannot sign before previous sequential signers complete',
          'SEQUENTIAL_ORDER_LOCKED'
        );
      }

      const placementJson = recipient.placementJson || {
        page: 1,
        x: 40,
        y: 80,
        width: 220,
        height: 55,
      };

      const sigRecord = await tx.signatureRecord.create({
        data: {
          organizationId: doc.organizationId,
          documentId: doc.id,
          recipientId: recipient.id,
          method,
          typedText: method === SignatureMethod.TYPED ? typedText : null,
          fontFamily: method === SignatureMethod.TYPED ? fontFamily : null,
          signatureStorageKey: sigStorageKey,
          signatureSha256,
          placementJson,
          consentAccepted: true,
          authVerifiedAt: now,
          ipAddress: ipAddress || null,
          userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
          signedAt: now,
        },
      });

      await tx.recipient.update({
        where: { id: recipient.id },
        data: {
          status: RecipientStatus.SIGNED,
          signedAt: now,
        },
      });

      await appendAuditEvent(tx, {
        organizationId: doc.organizationId,
        documentId: doc.id,
        recipientId: recipient.id,
        actorType: AuditActorType.RECIPIENT,
        actorId: recipient.id,
        actorLabel: recipient.email,
        eventType: 'recipient.signed',
        ipAddress,
        userAgent,
        documentSha256: signatureSha256,
        metadataJson: {
          signatureMethod: method,
          signingOrder: recipient.signingOrder,
        },
      });

      const remaining = doc.recipients.filter(
        (r) => r.id !== recipient.id && r.status !== RecipientStatus.SIGNED
      );

      if (remaining.length === 0) {
        const workingFile =
          doc.files.find((f) => f.fileType === DocumentFileType.PREPARED) ||
          doc.files.find((f) => f.fileType === DocumentFileType.ORIGINAL);

        if (!workingFile) {
          throw new AppError(500, 'Source PDF file missing for finalization', 'SOURCE_FILE_MISSING');
        }

        const workingBuffer = await storageAdapter.getObjectBuffer(workingFile.storageKey);
        const allSignatures = await tx.signatureRecord.findMany({
          where: { documentId: doc.id, organizationId: doc.organizationId },
          include: { recipient: true },
          orderBy: { signedAt: 'asc' },
        });

        const entriesWithAssets = await Promise.all(
          allSignatures.map(async (sr) => ({
            signatureRecord: sr,
            recipient: sr.recipient,
            pngBuffer:
              sr.method === SignatureMethod.DRAWN && sr.signatureStorageKey
                ? sr.recipientId === recipient.id && pngBuffer
                  ? pngBuffer
                  : await storageAdapter.getObjectBuffer(sr.signatureStorageKey)
                : null,
          }))
        );

        const finalized = await finalizeSignedPdf(workingBuffer, entriesWithAssets);
        const completedKey = `docs/${doc.organizationId}/${doc.id}/completed.pdf`;
        completedFileKeyToCleanupOnFailure = completedKey;

        const storedCompleted = await storageAdapter.putObject({
          key: completedKey,
          buffer: finalized.buffer,
          contentType: 'application/pdf',
        });

        await tx.documentFile.create({
          data: {
            organizationId: doc.organizationId,
            documentId: doc.id,
            fileType: DocumentFileType.COMPLETED,
            fileName: `${doc.title.replace(/[^a-zA-Z0-9._-]+/g, '_')}-completed.pdf`,
            mimeType: 'application/pdf',
            sizeBytes: storedCompleted.sizeBytes,
            storageKey: storedCompleted.storageKey,
            sha256Hash: storedCompleted.sha256Hash,
          },
        });

        await tx.document.update({
          where: { id: doc.id },
          data: {
            status: DocumentStatus.COMPLETED,
            completedAt: now,
          },
        });

        await tx.signingToken.updateMany({
          where: { documentId: doc.id, revokedAt: null },
          data: { revokedAt: now },
        });

        await appendAuditEvent(tx, {
          organizationId: doc.organizationId,
          documentId: doc.id,
          actorType: AuditActorType.SYSTEM,
          actorLabel: 'SigningWorkflowEngine',
          eventType: 'document.completed',
          documentSha256: storedCompleted.sha256Hash,
          metadataJson: {
            completedAt: now.toISOString(),
            totalSigners: doc.recipients.length,
          },
        });

        const certResult = await generateCompletionCertificate(tx, {
          organizationId: doc.organizationId,
          documentId: doc.id,
          providerValidated: false,
        });
        certificateKeyToCleanupOnFailure = certResult.certificateKey;

        for (const party of doc.recipients) {
          notificationsToQueue.push({
            jobName: 'SEND_DOCUMENT_COMPLETED',
            data: {
              to: party.email,
              recipientName: party.name,
              organizationName: doc.organization.name,
              documentTitle: doc.title,
            },
          });
        }
      } else if (doc.signingMode === SigningMode.SEQUENTIAL) {
        const nextOrder = Math.min(...remaining.map((r) => r.signingOrder));
        await tx.document.update({
          where: { id: doc.id },
          data: {
            status: DocumentStatus.IN_PROGRESS,
            currentSigningOrder: nextOrder,
          },
        });

        const nextSigners = remaining.filter(
          (r) => r.signingOrder === nextOrder && r.status === RecipientStatus.PENDING
        );

        const expiry = doc.expiresAt || new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
        for (const nextRecipient of nextSigners) {
          const rawToken = randomTokenHex(32);
          await tx.signingToken.create({
            data: {
              organizationId: doc.organizationId,
              documentId: doc.id,
              recipientId: nextRecipient.id,
              tokenHash: sha256Hex(rawToken),
              expiresAt: expiry,
            },
          });

          await tx.recipient.update({
            where: { id: nextRecipient.id },
            data: {
              status: RecipientStatus.SENT,
              notifiedAt: now,
            },
          });

          notificationsToQueue.push({
            jobName: 'SEND_SIGNING_INVITE',
            data: {
              to: nextRecipient.email,
              recipientName: nextRecipient.name,
              organizationName: doc.organization.name,
              documentTitle: doc.title,
              signingUrl: buildSigningUrl(rawToken),
              expiresAt: expiry.toISOString(),
              customMessage: doc.message || '',
            },
          });
        }
      } else {
        await tx.document.update({
          where: { id: doc.id },
          data: { status: DocumentStatus.IN_PROGRESS },
        });
      }

      return {
        signatureId: sigRecord.id,
        completed: remaining.length === 0,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
      };
    });

    for (const item of notificationsToQueue) {
      await enqueueNotification(item.jobName, item.data);
    }

    await emitWebhookEvent({
      organizationId: signerSession.organizationId,
      documentId: signerSession.documentId,
      eventType: 'recipient.signed',
      data: {
        recipientId: signerSession.recipientId,
        recipientName: txResult.recipientName,
        method,
      },
    }).catch(() => {});

    if (txResult.completed) {
      await emitWebhookEvent({
        organizationId: signerSession.organizationId,
        documentId: signerSession.documentId,
        eventType: 'document.completed',
        data: { completedAt: new Date().toISOString() },
      }).catch(() => {});
    }

    const updatedState = await getSignerSessionState(signerSession);
    return { signatureId: txResult.signatureId, state: updatedState };
  } catch (err) {
    if (sigStorageKey) {
      await storageAdapter.deleteObject(sigStorageKey);
    }
    if (completedFileKeyToCleanupOnFailure) {
      await storageAdapter.deleteObject(completedFileKeyToCleanupOnFailure);
    }
    if (certificateKeyToCleanupOnFailure) {
      await storageAdapter.deleteObject(certificateKeyToCleanupOnFailure);
    }
    throw err;
  }
}

/**
 * Streams the generated Completion Certificate PDF for an authenticated signer session once completed.
 */
export async function getSignerCertificatePdf(signerSession) {
  const docFile = await prisma.documentFile.findFirst({
    where: {
      organizationId: signerSession.organizationId,
      documentId: signerSession.documentId,
      fileType: DocumentFileType.CERTIFICATE,
    },
  });

  if (!docFile) {
    throw new AppError(404, 'Completion certificate is not available yet', 'CERTIFICATE_NOT_FOUND');
  }

  const buffer = await storageAdapter.getObjectBuffer(docFile.storageKey);
  return { docFile, buffer };
}

/**
 * Declines a document on behalf of the authenticated signer, terminating active workflows.
 */
export async function declineSignerDocument({
  signerSession,
  reason,
  ipAddress = null,
  userAgent = null,
}) {
  await expireOverdueDocuments();

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${signerSession.documentId}::uuid FOR UPDATE`;

    const doc = await tx.document.findFirst({
      where: {
        id: signerSession.documentId,
        organizationId: signerSession.organizationId,
      },
    });

    if (!doc) {
      throw new AppError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
    }

    if ([DocumentStatus.COMPLETED, DocumentStatus.DECLINED, DocumentStatus.EXPIRED].includes(doc.status)) {
      throw new AppError(409, `Document is already ${doc.status}`, 'INVALID_STATE');
    }

    const recipient = await tx.recipient.findFirst({
      where: {
        id: signerSession.recipientId,
        documentId: doc.id,
        organizationId: doc.organizationId,
      },
    });

    if (!recipient || ![RecipientStatus.SENT, RecipientStatus.VIEWED].includes(recipient.status)) {
      throw new AppError(409, 'Recipient cannot decline in current state', 'RECIPIENT_NOT_ELIGIBLE');
    }

    const now = new Date();
    await tx.recipient.update({
      where: { id: recipient.id },
      data: {
        status: RecipientStatus.DECLINED,
        declinedAt: now,
        declineReason: reason,
      },
    });

    await tx.document.update({
      where: { id: doc.id },
      data: {
        status: DocumentStatus.DECLINED,
        declinedAt: now,
        declineReason: reason,
      },
    });

    await tx.signingToken.updateMany({
      where: { documentId: doc.id, revokedAt: null },
      data: { revokedAt: now },
    });

    await appendAuditEvent(tx, {
      organizationId: doc.organizationId,
      documentId: doc.id,
      recipientId: recipient.id,
      actorType: AuditActorType.RECIPIENT,
      actorId: recipient.id,
      actorLabel: recipient.email,
      eventType: 'recipient.declined',
      ipAddress,
      userAgent,
      metadataJson: { reason },
    });

    await appendAuditEvent(tx, {
      organizationId: doc.organizationId,
      documentId: doc.id,
      actorType: AuditActorType.SYSTEM,
      actorLabel: 'SigningWorkflowEngine',
      eventType: 'document.declined',
      metadataJson: { declinedBy: recipient.email, reason },
    });
  });

  const state = await getSignerSessionState(signerSession);

  await emitWebhookEvent({
    organizationId: signerSession.organizationId,
    documentId: signerSession.documentId,
    eventType: 'recipient.declined',
    data: {
      recipientId: signerSession.recipientId,
      recipientName: state.recipient.name,
      reason,
    },
  }).catch(() => {});

  return state;
}
