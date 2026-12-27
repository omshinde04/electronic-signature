import { Router } from 'express';
import { OrgRole } from '@prisma/client';
import {
  listTemplatesController,
  getTemplateController,
  createTemplateController,
  streamTemplateFileController,
} from '../controllers/templateController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { singlePdfUpload } from '../middleware/upload.js';
import { createTemplateSchema, templateIdParamsSchema } from '../validators/documentValidators.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  listTemplatesController
);

router.get(
  '/:templateId',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  validate({ params: templateIdParamsSchema }),
  getTemplateController
);

router.get(
  '/:templateId/file',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  validate({ params: templateIdParamsSchema }),
  streamTemplateFileController
);

router.post(
  '/',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  singlePdfUpload('file'),
  validate({ body: createTemplateSchema }),
  createTemplateController
);

export default router;
