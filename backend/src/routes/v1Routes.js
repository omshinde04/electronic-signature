import { Router } from 'express';
import {
  v1ListDocumentsController,
  v1CreateDocumentController,
  v1GetDocumentController,
  v1SendDocumentController,
  v1DownloadFileController,
  v1GetAuditController,
} from '../controllers/v1DocumentController.js';
import { requireApiKey, requireApiScope } from '../middleware/apiKeyAuth.js';
import { validate } from '../middleware/validate.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  documentIdParamsSchema,
  documentFileParamsSchema,
  listDocumentsQuerySchema,
} from '../validators/documentValidators.js';
import { sendDocumentSchema } from '../validators/signingValidators.js';
import { v1CreateDocumentSchema } from '../validators/developerValidators.js';

const router = Router();

const v1RateLimiter = createRateLimiter({
  prefix: 'api-v1',
  windowMs: 60 * 1000,
  max: 120,
});

router.use(v1RateLimiter, requireApiKey);

router.get(
  '/documents',
  requireApiScope('documents:read'),
  validate({ query: listDocumentsQuerySchema }),
  v1ListDocumentsController
);

router.post(
  '/documents',
  requireApiScope('documents:write'),
  validate({ body: v1CreateDocumentSchema }),
  v1CreateDocumentController
);

router.get(
  '/documents/:documentId',
  requireApiScope('documents:read'),
  validate({ params: documentIdParamsSchema }),
  v1GetDocumentController
);

router.post(
  '/documents/:documentId/send',
  requireApiScope('documents:write'),
  validate({ params: documentIdParamsSchema, body: sendDocumentSchema }),
  v1SendDocumentController
);

router.get(
  '/documents/:documentId/files/:fileType',
  requireApiScope('documents:read'),
  validate({ params: documentFileParamsSchema }),
  v1DownloadFileController
);

router.get(
  '/documents/:documentId/audit',
  requireApiScope('documents:read'),
  validate({ params: documentIdParamsSchema }),
  v1GetAuditController
);

export default router;
