import { prisma } from '../config/prisma.js';
import {
  createDocumentFromTemplate,
  listOrganizationDocuments,
  getOrganizationDocument,
  getAuthorizedDocumentFile,
} from '../services/documentService.js';
import { configureDocumentWorkflow, sendDocumentForSigning } from '../services/workflowService.js';
import { getDocumentAuditTrail } from '../services/auditService.js';

export async function v1ListDocumentsController(req, res, next) {
  try {
    const docs = await listOrganizationDocuments({
      organizationId: req.apiAuth.organizationId,
      status: req.query.status,
    });
    res.status(200).json({ success: true, data: docs });
  } catch (err) {
    next(err);
  }
}

export async function v1CreateDocumentController(req, res, next) {
  try {
    const idempotencyKey = req.get('idempotency-key')?.trim() || null;
    const organizationId = req.apiAuth.organizationId;

    if (idempotencyKey) {
      const existing = await prisma.document.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId,
            idempotencyKey,
          },
        },
        include: {
          template: { select: { id: true, name: true, fieldSchemaJson: true } },
          files: {
            select: { id: true, fileType: true, fileName: true, sizeBytes: true, sha256Hash: true, createdAt: true },
          },
          recipients: { orderBy: { signingOrder: 'asc' } },
        },
      });
      if (existing) {
        return res.status(200).json({ success: true, idempotentReplay: true, data: existing });
      }
    }

    let doc = await createDocumentFromTemplate({
      organizationId,
      userId: req.apiAuth.apiKey.createdById,
      actorLabel: `api_key:${req.apiAuth.apiKey.keyPrefix}`,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      templateId: req.body.templateId,
      title: req.body.title,
      message: req.body.message,
      fieldValues: req.body.fieldValues,
      idempotencyKey,
    });

    if (req.body.recipients && req.body.recipients.length > 0) {
      doc = await configureDocumentWorkflow({
        organizationId,
        documentId: doc.id,
        signingMode: req.body.signingMode,
        recipients: req.body.recipients,
      });
    }

    if (req.body.sendImmediately) {
      doc = await sendDocumentForSigning({
        organizationId,
        documentId: doc.id,
        expiresInHours: req.body.expiresInHours,
        actorLabel: `api_key:${req.apiAuth.apiKey.keyPrefix}`,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
    }

    return res.status(201).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

export async function v1GetDocumentController(req, res, next) {
  try {
    const doc = await getOrganizationDocument({
      organizationId: req.apiAuth.organizationId,
      documentId: req.params.documentId,
    });
    res.status(200).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

export async function v1SendDocumentController(req, res, next) {
  try {
    const doc = await sendDocumentForSigning({
      organizationId: req.apiAuth.organizationId,
      documentId: req.params.documentId,
      expiresInHours: req.body?.expiresInHours,
      actorLabel: `api_key:${req.apiAuth.apiKey.keyPrefix}`,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(200).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

export async function v1DownloadFileController(req, res, next) {
  try {
    const { docFile, buffer } = await getAuthorizedDocumentFile({
      organizationId: req.apiAuth.organizationId,
      documentId: req.params.documentId,
      fileType: req.params.fileType,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${docFile.fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function v1GetAuditController(req, res, next) {
  try {
    const audit = await getDocumentAuditTrail({
      organizationId: req.apiAuth.organizationId,
      documentId: req.params.documentId,
    });
    res.status(200).json({ success: true, data: audit });
  } catch (err) {
    next(err);
  }
}
