import {
  createDocumentFromUpload,
  createDocumentFromTemplate,
  listOrganizationDocuments,
  getOrganizationDocument,
  getAuthorizedDocumentFile,
  generateDocumentDownloadLink,
  getDocumentFileBySignedToken,
} from '../services/documentService.js';
import { getDocumentAuditTrail } from '../services/auditService.js';

export async function uploadDocumentController(req, res, next) {
  try {
    const doc = await createDocumentFromUpload({
      organizationId: req.auth.organizationId,
      userId: req.auth.user.id,
      actorLabel: req.auth.user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      title: req.body.title,
      message: req.body.message,
      file: req.file,
    });
    res.status(201).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

export async function createFromTemplateController(req, res, next) {
  try {
    const doc = await createDocumentFromTemplate({
      organizationId: req.auth.organizationId,
      userId: req.auth.user.id,
      actorLabel: req.auth.user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      ...req.body,
    });
    res.status(201).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

export async function listDocumentsController(req, res, next) {
  try {
    const docs = await listOrganizationDocuments({
      organizationId: req.auth.organizationId,
      status: req.query.status,
    });
    res.status(200).json({ success: true, data: docs });
  } catch (err) {
    next(err);
  }
}

export async function getDocumentController(req, res, next) {
  try {
    const doc = await getOrganizationDocument({
      organizationId: req.auth.organizationId,
      documentId: req.params.documentId,
    });
    res.status(200).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

export async function streamDocumentFileController(req, res, next) {
  try {
    const { docFile, buffer } = await getAuthorizedDocumentFile({
      organizationId: req.auth.organizationId,
      documentId: req.params.documentId,
      fileType: req.params.fileType,
    });
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${docFile.fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function createDownloadLinkController(req, res, next) {
  try {
    const link = await generateDocumentDownloadLink({
      organizationId: req.auth.organizationId,
      documentId: req.params.documentId,
      fileType: req.params.fileType,
    });
    res.status(200).json({ success: true, data: link });
  } catch (err) {
    next(err);
  }
}

export async function signedDownloadController(req, res, next) {
  try {
    const { docFile, buffer } = await getDocumentFileBySignedToken(req.params.token);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${docFile.fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function getDocumentAuditController(req, res, next) {
  try {
    const audit = await getDocumentAuditTrail({
      organizationId: req.auth.organizationId,
      documentId: req.params.documentId,
    });
    res.status(200).json({ success: true, data: audit });
  } catch (err) {
    next(err);
  }
}
