import crypto from 'node:crypto';
import { AuditActorType, DocumentFileType, DocumentStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import {
  storageAdapter,
  createSignedDownloadToken,
  verifySignedDownloadToken,
} from '../adapters/storageAdapter.js';
import {
  validateAndParsePdf,
  extractAcroFormSchema,
  populateTemplatePdf,
} from './pdfService.js';
import { getTemplateById } from './templateService.js';
import { appendAuditEvent } from './auditService.js';
import { emitWebhookEvent } from './webhookService.js';
import { AppError } from '../utils/appError.js';

function sanitizeFileName(name, fallback = 'document.pdf') {
  const cleaned = String(name || fallback)
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 120);
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

/**
 * Creates a DRAFT document from a direct PDF upload, preserving the immutable ORIGINAL file.
 */
export async function createDocumentFromUpload({
  organizationId,
  userId,
  actorLabel = null,
  ipAddress = null,
  userAgent = null,
  title,
  message,
  file,
  idempotencyKey = null,
}) {
  if (!file?.buffer) {
    throw new AppError(400, 'PDF file is required', 'FILE_REQUIRED');
  }

  const pdfDoc = await validateAndParsePdf(file.buffer);
  const extractedFields = extractAcroFormSchema(pdfDoc);
  const documentId = crypto.randomUUID();
  const originalKey = `docs/${organizationId}/${documentId}/original.pdf`;

  const stored = await storageAdapter.putObject({
    key: originalKey,
    buffer: file.buffer,
    contentType: 'application/pdf',
  });

  try {
    const doc = await prisma.$transaction(async (tx) => {
      const createdDoc = await tx.document.create({
        data: {
          id: documentId,
          organizationId,
          createdById: userId,
          title,
          message: message || null,
          status: DocumentStatus.DRAFT,
          fieldValuesJson: extractedFields.length > 0 ? { _detectedFields: extractedFields } : null,
          idempotencyKey,
        },
      });

      await tx.documentFile.create({
        data: {
          organizationId,
          documentId: createdDoc.id,
          fileType: DocumentFileType.ORIGINAL,
          fileName: sanitizeFileName(file.originalname, `${title}.pdf`),
          mimeType: 'application/pdf',
          sizeBytes: stored.sizeBytes,
          storageKey: stored.storageKey,
          sha256Hash: stored.sha256Hash,
        },
      });

      await appendAuditEvent(tx, {
        organizationId,
        documentId: createdDoc.id,
        actorType: AuditActorType.USER,
        actorId: userId,
        actorLabel,
        eventType: 'document.uploaded',
        ipAddress,
        userAgent,
        documentSha256: stored.sha256Hash,
        metadataJson: { title, sizeBytes: stored.sizeBytes },
      });

      return tx.document.findUnique({
        where: { id: createdDoc.id },
        include: { files: true, recipients: true },
      });
    });

    await emitWebhookEvent({
      organizationId,
      documentId: doc.id,
      eventType: 'document.created',
      data: { title: doc.title, status: doc.status, source: 'upload' },
    }).catch(() => {});

    return doc;
  } catch (err) {
    await storageAdapter.deleteObject(originalKey);
    throw err;
  }
}

/**
 * Creates a DRAFT document from a pre-built template, populating fillable AcroForm fields
 * into a separate PREPARED PDF while preserving the ORIGINAL template PDF copy.
 */
export async function createDocumentFromTemplate({
  organizationId,
  userId,
  actorLabel = null,
  ipAddress = null,
  userAgent = null,
  templateId,
  title,
  message,
  fieldValues = {},
  idempotencyKey = null,
}) {
  const template = await getTemplateById({ templateId, organizationId });
  const originalBuffer = await storageAdapter.getObjectBuffer(template.storageKey);
  const populated = await populateTemplatePdf(originalBuffer, fieldValues);

  const documentId = crypto.randomUUID();
  const originalKey = `docs/${organizationId}/${documentId}/original.pdf`;
  const preparedKey = `docs/${organizationId}/${documentId}/prepared.pdf`;

  const storedOriginal = await storageAdapter.putObject({
    key: originalKey,
    buffer: originalBuffer,
    contentType: 'application/pdf',
  });

  const storedPrepared = await storageAdapter.putObject({
    key: preparedKey,
    buffer: populated.buffer,
    contentType: 'application/pdf',
  });

  try {
    const doc = await prisma.$transaction(async (tx) => {
      const createdDoc = await tx.document.create({
        data: {
          id: documentId,
          organizationId,
          templateId: template.id,
          createdById: userId,
          title,
          message: message || null,
          status: DocumentStatus.DRAFT,
          fieldValuesJson: fieldValues,
          idempotencyKey,
        },
      });

      await tx.documentFile.createMany({
        data: [
          {
            organizationId,
            documentId: createdDoc.id,
            fileType: DocumentFileType.ORIGINAL,
            fileName: sanitizeFileName(`${title}-original.pdf`),
            mimeType: 'application/pdf',
            sizeBytes: storedOriginal.sizeBytes,
            storageKey: storedOriginal.storageKey,
            sha256Hash: storedOriginal.sha256Hash,
          },
          {
            organizationId,
            documentId: createdDoc.id,
            fileType: DocumentFileType.PREPARED,
            fileName: sanitizeFileName(`${title}-prepared.pdf`),
            mimeType: 'application/pdf',
            sizeBytes: storedPrepared.sizeBytes,
            storageKey: storedPrepared.storageKey,
            sha256Hash: storedPrepared.sha256Hash,
          },
        ],
      });

      await appendAuditEvent(tx, {
        organizationId,
        documentId: createdDoc.id,
        actorType: AuditActorType.USER,
        actorId: userId,
        actorLabel,
        eventType: 'document.created',
        ipAddress,
        userAgent,
        documentSha256: storedPrepared.sha256Hash,
        metadataJson: {
          title,
          templateId: template.id,
          templateName: template.name,
          originalSha256: storedOriginal.sha256Hash,
        },
      });

      return tx.document.findUnique({
        where: { id: createdDoc.id },
        include: {
          template: { select: { id: true, name: true, fieldSchemaJson: true } },
          files: true,
          recipients: true,
        },
      });
    });

    await emitWebhookEvent({
      organizationId,
      documentId: doc.id,
      eventType: 'document.created',
      data: { title: doc.title, status: doc.status, templateId: template.id },
    }).catch(() => {});

    return doc;
  } catch (err) {
    await Promise.all([
      storageAdapter.deleteObject(originalKey),
      storageAdapter.deleteObject(preparedKey),
    ]);
    throw err;
  }
}

/**
 * Lists documents scoped strictly to the authenticated organization.
 */
export async function listOrganizationDocuments({ organizationId, status }) {
  return prisma.document.findMany({
    where: {
      organizationId,
      ...(status ? { status } : {}),
    },
    include: {
      template: { select: { id: true, name: true } },
      createdBy: { select: { id: true, fullName: true, email: true } },
      files: {
        select: { id: true, fileType: true, fileName: true, sizeBytes: true, sha256Hash: true, createdAt: true },
      },
      _count: { select: { recipients: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Fetches full document details with tenant isolation enforcement.
 */
export async function getOrganizationDocument({ organizationId, documentId }) {
  const doc = await prisma.document.findFirst({
    where: { id: documentId, organizationId },
    include: {
      template: { select: { id: true, name: true, fieldSchemaJson: true } },
      createdBy: { select: { id: true, fullName: true, email: true } },
      files: {
        select: { id: true, fileType: true, fileName: true, sizeBytes: true, sha256Hash: true, createdAt: true },
      },
      recipients: {
        orderBy: { signingOrder: 'asc' },
      },
      completionCertificate: true,
    },
  });

  if (!doc) {
    throw new AppError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  return doc;
}

/**
 * Loads a private document file buffer after verifying tenant ownership.
 */
export async function getAuthorizedDocumentFile({ organizationId, documentId, fileType }) {
  const docFile = await prisma.documentFile.findFirst({
    where: {
      organizationId,
      documentId,
      fileType,
    },
  });

  if (!docFile) {
    throw new AppError(404, `Document file (${fileType}) not found`, 'FILE_NOT_FOUND');
  }

  const buffer = await storageAdapter.getObjectBuffer(docFile.storageKey);
  return { docFile, buffer };
}

/**
 * Generates a short-lived signed download URL path for an authorized organization file.
 */
export async function generateDocumentDownloadLink({ organizationId, documentId, fileType }) {
  const docFile = await prisma.documentFile.findFirst({
    where: { organizationId, documentId, fileType },
  });

  if (!docFile) {
    throw new AppError(404, `Document file (${fileType}) not found`, 'FILE_NOT_FOUND');
  }

  const token = createSignedDownloadToken({
    organizationId,
    documentId,
    fileType,
    ttlSeconds: 60,
  });

  return {
    downloadPath: `/api/downloads/${token}`,
    expiresInSeconds: 60,
    fileName: docFile.fileName,
  };
}

/**
 * Streams a private file using a verified short-lived HMAC download token.
 */
export async function getDocumentFileBySignedToken(token) {
  const claims = verifySignedDownloadToken(token);
  return getAuthorizedDocumentFile({
    organizationId: claims.orgId,
    documentId: claims.docId,
    fileType: claims.fileType,
  });
}
