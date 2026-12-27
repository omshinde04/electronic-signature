import { Router } from 'express';
import { OrgRole } from '@prisma/client';
import {
  getOrgOverviewController,
  listMembersController,
  addMemberController,
  updateMemberRoleController,
  removeMemberController,
} from '../controllers/orgController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  inviteMemberSchema,
  updateMemberRoleSchema,
  memberIdParamsSchema,
} from '../validators/orgValidators.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER, OrgRole.RECIPIENT),
  getOrgOverviewController
);

router.get(
  '/members',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER),
  listMembersController
);

router.post(
  '/members',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  validate({ body: inviteMemberSchema }),
  addMemberController
);

router.patch(
  '/members/:memberId',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  validate({ params: memberIdParamsSchema, body: updateMemberRoleSchema }),
  updateMemberRoleController
);

router.delete(
  '/members/:memberId',
  requireRole(OrgRole.OWNER, OrgRole.ADMIN),
  validate({ params: memberIdParamsSchema }),
  removeMemberController
);

export default router;
