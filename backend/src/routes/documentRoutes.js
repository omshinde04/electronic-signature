import { Router } from 'express';
import { OrgRole } from '@prisma/client';
import {
  uploadDocumentController,
  createFromTemplateController,
  listDocumentsController,
  getDocumentController,
  streamDocumentFileController,
  createDownloadLinkController,
  getDocumentAuditController,
} from '../controllers/documentController.js';
import {
  configureWorkflowController,
  sendDocumentController,
  remindRecipientController,
} from '../controllers/workflowController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { singlePdfUpload } from '../middleware/upload.js';
import {
  uploadDocumentBodySchema,
  createFromTemplateSchema,
  documentIdParamsSchema,
  documentFileParamsSchema,
  listDocumentsQuerySchema,
} from '../validators/documentValidators.js';
import {
  configureWorkflowSchema,
  sendDocumentSchema,
  recipientActionParamsSchema,
} from '../validators/signingValidators.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  validate({ query: listDocumentsQuerySchema }),
  listDocumentsController
);

router.post(
  '/upload',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  singlePdfUpload('file'),
  validate({ body: uploadDocumentBodySchema }),
  uploadDocumentController
);

router.post(
  '/from-template',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  validate({ body: createFromTemplateSchema }),
  createFromTemplateController
);

router.get(
  '/:documentId',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  validate({ params: documentIdParamsSchema }),
  getDocumentController
);

router.get(
  '/:documentId/audit',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  validate({ params: documentIdParamsSchema }),
  getDocumentAuditController
);

router.get(
  '/:documentId/files/:fileType',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  validate({ params: documentFileParamsSchema }),
  streamDocumentFileController
);

router.post(
  '/:documentId/files/:fileType/download-link',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  validate({ params: documentFileParamsSchema }),
  createDownloadLinkController
);

router.put(
  '/:documentId/recipients',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  validate({ params: documentIdParamsSchema, body: configureWorkflowSchema }),
  configureWorkflowController
);

router.post(
  '/:documentId/send',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  validate({ params: documentIdParamsSchema, body: sendDocumentSchema }),
  sendDocumentController
);

router.post(
  '/:documentId/recipients/:recipientId/remind',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  validate({ params: recipientActionParamsSchema }),
  remindRecipientController
);

export default router;
