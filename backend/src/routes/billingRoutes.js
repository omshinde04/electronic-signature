import { Router } from 'express';
import { OrgRole } from '@prisma/client';
import {
  getBillingController,
  checkoutProPlanController,
} from '../controllers/billingController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  getBillingController
);

router.post(
  '/checkout',
  requireRole(OrgRole.OWNER),
  checkoutProPlanController
);

export default router;
