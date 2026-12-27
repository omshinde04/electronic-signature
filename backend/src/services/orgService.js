import { OrgRole } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import { hashPassword } from '../utils/crypto.js';

/**
 * Returns details and subscription summary for the authenticated user's active organization.
 */
export async function getOrganizationOverview(organizationId) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    include: {
      subscription: {
        include: {
          plan: {
            select: {
              code: true,
              name: true,
              monthlyDocLimit: true,
              trialDays: true,
              priceInrPaise: true,
            },
          },
        },
      },
      _count: {
        select: {
          memberships: true,
          documents: true,
        },
      },
    },
  });

  if (!org) {
    throw new AppError(404, 'Organization not found', 'NOT_FOUND');
  }

  return org;
}

/**
 * Lists all members strictly scoped to the given organizationId.
 */
export async function listOrganizationMembers(organizationId) {
  const memberships = await prisma.membership.findMany({
    where: { organizationId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          fullName: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  return memberships.map((m) => ({
    id: m.id,
    role: m.role,
    createdAt: m.createdAt,
    user: m.user,
  }));
}

/**
 * Adds an existing or newly created user to the organization with role enforcement.
 */
export async function addOrganizationMember({
  organizationId,
  actorRole,
  actorUserId,
  email,
  fullName,
  password,
  role,
}) {
  if (role === OrgRole.OWNER && actorRole !== OrgRole.OWNER) {
    throw new AppError(403, 'Only an organization OWNER can assign the OWNER role', 'FORBIDDEN_ROLE');
  }

  const existingUser = await prisma.user.findUnique({ where: { email } });

  if (existingUser) {
    const existingMembership = await prisma.membership.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: existingUser.id,
        },
      },
    });

    if (existingMembership) {
      throw new AppError(409, 'User is already a member of this organization', 'ALREADY_MEMBER');
    }

    const membership = await prisma.membership.create({
      data: {
        organizationId,
        userId: existingUser.id,
        role,
        invitedById: actorUserId,
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            isActive: true,
            lastLoginAt: true,
            createdAt: true,
          },
        },
      },
    });

    return {
      id: membership.id,
      role: membership.role,
      createdAt: membership.createdAt,
      user: membership.user,
    };
  }

  if (!password) {
    throw new AppError(
      400,
      'A temporary password (min 8 chars) is required when creating a new user account',
      'PASSWORD_REQUIRED'
    );
  }

  const passwordHash = await hashPassword(password);

  const membership = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        fullName,
        passwordHash,
      },
    });

    return tx.membership.create({
      data: {
        organizationId,
        userId: user.id,
        role,
        invitedById: actorUserId,
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            isActive: true,
            lastLoginAt: true,
            createdAt: true,
          },
        },
      },
    });
  });

  return {
    id: membership.id,
    role: membership.role,
    createdAt: membership.createdAt,
    user: membership.user,
  };
}

/**
 * Updates a member's role within the tenant while protecting OWNER hierarchy and last-owner invariant.
 */
export async function updateOrganizationMemberRole({
  organizationId,
  actorRole,
  memberId,
  newRole,
}) {
  const target = await prisma.membership.findFirst({
    where: { id: memberId, organizationId },
  });

  if (!target) {
    throw new AppError(404, 'Organization member not found', 'NOT_FOUND');
  }

  if ((target.role === OrgRole.OWNER || newRole === OrgRole.OWNER) && actorRole !== OrgRole.OWNER) {
    throw new AppError(403, 'Only an organization OWNER can modify OWNER roles', 'FORBIDDEN_ROLE');
  }

  if (target.role === OrgRole.OWNER && newRole !== OrgRole.OWNER) {
    const ownerCount = await prisma.membership.count({
      where: { organizationId, role: OrgRole.OWNER },
    });
    if (ownerCount <= 1) {
      throw new AppError(409, 'Organization must retain at least one OWNER', 'LAST_OWNER');
    }
  }

  const updated = await prisma.membership.update({
    where: { id: target.id },
    data: { role: newRole },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          fullName: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
        },
      },
    },
  });

  return {
    id: updated.id,
    role: updated.role,
    createdAt: updated.createdAt,
    user: updated.user,
  };
}

/**
 * Removes a member from the organization, preventing cross-tenant IDOR and last-owner removal.
 */
export async function removeOrganizationMember({ organizationId, actorRole, memberId }) {
  const target = await prisma.membership.findFirst({
    where: { id: memberId, organizationId },
  });

  if (!target) {
    throw new AppError(404, 'Organization member not found', 'NOT_FOUND');
  }

  if (target.role === OrgRole.OWNER && actorRole !== OrgRole.OWNER) {
    throw new AppError(403, 'Only an organization OWNER can remove another OWNER', 'FORBIDDEN_ROLE');
  }

  if (target.role === OrgRole.OWNER) {
    const ownerCount = await prisma.membership.count({
      where: { organizationId, role: OrgRole.OWNER },
    });
    if (ownerCount <= 1) {
      throw new AppError(409, 'Cannot remove the last OWNER of the organization', 'LAST_OWNER');
    }
  }

  await prisma.membership.delete({ where: { id: target.id } });
}
