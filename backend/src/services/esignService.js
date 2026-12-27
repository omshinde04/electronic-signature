import crypto from 'node:crypto';
import {
  AuditActorType,
  DocumentFileType,
  DocumentStatus,
  EsignProviderStatus,
  RecipientStatus,
  SignatureMethod,
} from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';
import { esignAdapter, getEsignProviderStatus } from '../adapters/esignAdapter.js';
import { appendAuditEvent } from './auditService.js';

/**
 * Initiates an Aadhaar eSign provider transaction for an AADHAAR_ESIGN recipient.
 * Never simulates a completed Aadhaar eSign.
 */
export async function initiateAadhaarEsignForSigner({ signerSession, ipAddress, userAgent }) {
  const recipient = await prisma.recipient.findFirst({
    where: {
      id: signerSession.recipientId,
      documentId: signerSession.documentId,
      organizationId: signerSession.organizationId,
    },
    include: {
      document: {
        include: {
          files: true,
        },
      },
    },
  });

  if (!recipient) {
    throw new AppError(404, 'Signer session not found', 'NOT_FOUND');
  }

  if (recipient.signatureMethod !== SignatureMethod.AADHAAR_ESIGN) {
    throw new AppError(
      422,
      'This recipient is not configured for provider-backed Aadhaar eSign',
      'ESIGN_NOT_ENABLED_FOR_RECIPIENT'
    );
  }

  if (![RecipientStatus.SENT, RecipientStatus.VIEWED].includes(recipient.status)) {
    throw new AppError(409, 'Recipient is not eligible to initiate eSign', 'RECIPIENT_NOT_ELIGIBLE');
  }

  const workingFile =
    recipient.document.files.find((f) => f.fileType === DocumentFileType.PREPARED) ||
    recipient.document.files.find((f) => f.fileType === DocumentFileType.ORIGINAL);

  if (!workingFile) {
    throw new AppError(500, 'Source PDF missing', 'SOURCE_FILE_MISSING');
  }

  const txnRef = `ESIGN-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const callbackUrl = `${env.FRONTEND_URL.replace(/\/+$/, '')}/api/webhooks/esign/callback`;

  // Will throw honest 503 ESIGN_PROVIDER_ONBOARDING_REQUIRED when ESIGN_DRIVER=pending_onboarding
  const initiation = await esignAdapter.initiateSigning({
    txnRef,
    inputDocSha256: workingFile.sha256Hash,
    signerName: recipient.name,
    callbackUrl,
  });

  const txnRecord = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${recipient.documentId}::uuid FOR UPDATE`;

    const created = await tx.esignTransaction.create({
      data: {
        organizationId: recipient.organizationId,
        documentId: recipient.documentId,
        recipientId: recipient.id,
        providerName: initiation.providerName,
        txnRef,
        inputDocSha256: workingFile.sha256Hash,
        status: EsignProviderStatus.INITIATED,
      },
    });

    await tx.document.update({
      where: { id: recipient.documentId },
      data: { status: DocumentStatus.PENDING_PROVIDER },
    });

    await appendAuditEvent(tx, {
      organizationId: recipient.organizationId,
      documentId: recipient.documentId,
      recipientId: recipient.id,
      actorType: AuditActorType.RECIPIENT,
      actorId: recipient.id,
      actorLabel: recipient.email,
      eventType: 'esign.initiated',
      ipAddress,
      userAgent,
      documentSha256: workingFile.sha256Hash,
      metadataJson: {
        providerName: initiation.providerName,
        txnRef,
        mode: initiation.mode,
      },
    });

    return created;
  });

  return {
    transaction: txnRecord,
    providerStatus: getEsignProviderStatus(),
    initiation,
  };
}

/**
 * Processes and cryptographically verifies an asynchronous ESP callback payload.
 */
export async function processEsignProviderCallback({ rawBodyBuffer, headers }) {
  const verified = await esignAdapter.verifyCallback(rawBodyBuffer, headers);

  if (!verified?.txnRef) {
    throw new AppError(400, 'Callback missing txnRef', 'INVALID_ESIGN_CALLBACK');
  }

  return prisma.$transaction(async (tx) => {
    const txn = await tx.esignTransaction.findUnique({
      where: { txnRef: verified.txnRef },
    });

    if (!txn) {
      throw new AppError(404, 'Unknown eSign transaction reference', 'ESIGN_TXN_NOT_FOUND');
    }

    if ([EsignProviderStatus.VERIFIED, EsignProviderStatus.FAILED].includes(txn.status)) {
      return { duplicate: true, transaction: txn };
    }

    const succeeded = verified.status === 'SUCCESS' || verified.status === 'VERIFIED';
    const nextStatus = succeeded ? EsignProviderStatus.VERIFIED : EsignProviderStatus.FAILED;

    const updated = await tx.esignTransaction.update({
      where: { id: txn.id },
      data: {
        status: nextStatus,
        providerResponseCode: verified.responseCode || null,
        providerCertSubject: verified.certSubject || null,
        rawCallbackMetaJson: verified.sanitizedMeta || null,
        verifiedAt: succeeded ? new Date() : null,
      },
    });

    await appendAuditEvent(tx, {
      organizationId: txn.organizationId,
      documentId: txn.documentId,
      recipientId: txn.recipientId,
      actorType: AuditActorType.ESIGN_PROVIDER,
      actorLabel: txn.providerName,
      eventType: 'provider.callback_received',
      metadataJson: {
        txnRef: txn.txnRef,
        status: nextStatus,
        responseCode: verified.responseCode,
        certSubject: verified.certSubject,
      },
    });

    return { duplicate: false, transaction: updated };
  });
}
