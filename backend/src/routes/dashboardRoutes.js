import { Router } from 'express';
import { OrgRole } from '@prisma/client';
import { getDashboardController } from '../controllers/dashboardController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  getDashboardController
);

export default router;
