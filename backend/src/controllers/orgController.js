import {
  getOrganizationOverview,
  listOrganizationMembers,
  addOrganizationMember,
  updateOrganizationMemberRole,
  removeOrganizationMember,
} from '../services/orgService.js';

export async function getOrgOverviewController(req, res, next) {
  try {
    const org = await getOrganizationOverview(req.auth.organizationId);
    res.status(200).json({ success: true, data: org });
  } catch (err) {
    next(err);
  }
}

export async function listMembersController(req, res, next) {
  try {
    const members = await listOrganizationMembers(req.auth.organizationId);
    res.status(200).json({ success: true, data: members });
  } catch (err) {
    next(err);
  }
}

export async function addMemberController(req, res, next) {
  try {
    const member = await addOrganizationMember({
      organizationId: req.auth.organizationId,
      actorRole: req.auth.role,
      actorUserId: req.auth.user.id,
      ...req.body,
    });
    res.status(201).json({ success: true, data: member });
  } catch (err) {
    next(err);
  }
}

export async function updateMemberRoleController(req, res, next) {
  try {
    const member = await updateOrganizationMemberRole({
      organizationId: req.auth.organizationId,
      actorRole: req.auth.role,
      memberId: req.params.memberId,
      newRole: req.body.role,
    });
    res.status(200).json({ success: true, data: member });
  } catch (err) {
    next(err);
  }
}

export async function removeMemberController(req, res, next) {
  try {
    await removeOrganizationMember({
      organizationId: req.auth.organizationId,
      actorRole: req.auth.role,
      memberId: req.params.memberId,
    });
    res.status(200).json({ success: true, data: { removed: true } });
  } catch (err) {
    next(err);
  }
}
