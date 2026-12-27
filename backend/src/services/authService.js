import crypto from 'node:crypto';
import { PlanCode, OrgRole, SubscriptionStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import {
  hashPassword,
  verifyPassword,
  sha256Hex,
  randomTokenHex,
  signAccessToken,
  createOrgSlug,
} from '../utils/crypto.js';

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function issueTokenPair(tx, { userId, organizationId, familyId, ipAddress, userAgent }) {
  const rawRefreshToken = randomTokenHex(32);
  const tokenHash = sha256Hex(rawRefreshToken);
  const refreshRecord = await tx.refreshToken.create({
    data: {
      userId,
      tokenHash,
      familyId: familyId || crypto.randomUUID(),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      ipAddress: ipAddress || null,
      userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
    },
  });

  const accessToken = signAccessToken({ sub: userId, orgId: organizationId });
  return { accessToken, rawRefreshToken, refreshRecord };
}

function sanitizeSessionPayload({ user, memberships, activeOrganizationId }) {
  const activeMembership =
    memberships.find((m) => m.organizationId === activeOrganizationId) || memberships[0];

  return {
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      lastLoginAt: user.lastLoginAt,
    },
    activeOrganization: activeMembership.organization,
    role: activeMembership.role,
    memberships: memberships.map((m) => ({
      id: m.id,
      role: m.role,
      organization: m.organization,
    })),
  };
}

/**
 * Registers a new user, provisions their organization as OWNER, assigns a TRIAL subscription,
 * and issues an initial access + refresh token pair.
 */
export async function registerOrganizationUser({
  fullName,
  email,
  password,
  organizationName,
  ipAddress,
  userAgent,
}) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
  }

  const trialPlan = await prisma.subscriptionPlan.findUnique({
    where: { code: PlanCode.TRIAL },
  });
  if (!trialPlan) {
    throw new AppError(500, 'Default TRIAL subscription plan is not seeded', 'PLAN_MISSING');
  }

  const passwordHash = await hashPassword(password);
  const now = new Date();
  const trialDays = trialPlan.trialDays ?? 14;
  const trialEndsAt = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        fullName,
        passwordHash,
        lastLoginAt: now,
      },
    });

    const organization = await tx.organization.create({
      data: {
        name: organizationName,
        slug: createOrgSlug(organizationName),
      },
    });

    const membership = await tx.membership.create({
      data: {
        organizationId: organization.id,
        userId: user.id,
        role: OrgRole.OWNER,
      },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
      },
    });

    await tx.organizationSubscription.create({
      data: {
        organizationId: organization.id,
        planId: trialPlan.id,
        status: SubscriptionStatus.TRIALING,
        providerName: 'sandbox',
        trialEndsAt,
        currentPeriodStart: now,
        currentPeriodEnd: trialEndsAt,
        docsUsedInPeriod: 0,
      },
    });

    const tokens = await issueTokenPair(tx, {
      userId: user.id,
      organizationId: organization.id,
      ipAddress,
      userAgent,
    });

    return { user, membership, organization, tokens };
  });

  return {
    session: sanitizeSessionPayload({
      user: result.user,
      memberships: [result.membership],
      activeOrganizationId: result.organization.id,
    }),
    accessToken: result.tokens.accessToken,
    refreshToken: result.tokens.rawRefreshToken,
    organizationId: result.organization.id,
  };
}

/**
 * Authenticates an existing user with Argon2id verification and issues session tokens.
 */
export async function loginUser({ email, password, ipAddress, userAgent }) {
  const user = await prisma.user.findUnique({
    where: { email },
    include: {
      memberships: {
        include: {
          organization: { select: { id: true, name: true, slug: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!user) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const passwordValid = await verifyPassword(user.passwordHash, password);
  if (!passwordValid) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new AppError(403, 'Account is deactivated', 'ACCOUNT_DISABLED');
  }

  if (user.memberships.length === 0) {
    throw new AppError(403, 'No organization membership found for this user', 'NO_ORGANIZATION');
  }

  const activeOrgId = user.memberships[0].organizationId;
  const now = new Date();

  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    });
    return issueTokenPair(tx, {
      userId: user.id,
      organizationId: activeOrgId,
      ipAddress,
      userAgent,
    });
  });

  return {
    session: sanitizeSessionPayload({
      user: { ...user, lastLoginAt: now },
      memberships: user.memberships,
      activeOrganizationId: activeOrgId,
    }),
    accessToken: tokens.accessToken,
    refreshToken: tokens.rawRefreshToken,
    organizationId: activeOrgId,
  };
}

/**
 * Rotates a refresh token, enforcing reuse detection by revoking the token family on replay.
 */
export async function refreshUserSession({ rawRefreshToken, requestedOrgId, ipAddress, userAgent }) {
  if (!rawRefreshToken) {
    throw new AppError(401, 'Refresh token missing', 'UNAUTHORIZED');
  }

  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          memberships: {
            include: {
              organization: { select: { id: true, name: true, slug: true } },
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
  });

  if (!existing) {
    throw new AppError(401, 'Invalid refresh token', 'UNAUTHORIZED');
  }

  if (existing.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new AppError(401, 'Refresh token reuse detected. Please log in again.', 'TOKEN_REUSE_DETECTED');
  }

  if (existing.expiresAt < new Date() || !existing.user.isActive) {
    throw new AppError(401, 'Refresh token expired', 'UNAUTHORIZED');
  }

  const memberships = existing.user.memberships;
  if (memberships.length === 0) {
    throw new AppError(403, 'No active organization membership', 'NO_ORGANIZATION');
  }

  const matchedMembership = requestedOrgId
    ? memberships.find((m) => m.organizationId === requestedOrgId)
    : memberships[0];
  const activeOrgId = (matchedMembership || memberships[0]).organizationId;

  const rotated = await prisma.$transaction(async (tx) => {
    const nextPair = await issueTokenPair(tx, {
      userId: existing.userId,
      organizationId: activeOrgId,
      familyId: existing.familyId,
      ipAddress,
      userAgent,
    });

    await tx.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedById: nextPair.refreshRecord.id,
      },
    });

    return nextPair;
  });

  return {
    session: sanitizeSessionPayload({
      user: existing.user,
      memberships,
      activeOrganizationId: activeOrgId,
    }),
    accessToken: rotated.accessToken,
    refreshToken: rotated.rawRefreshToken,
    organizationId: activeOrgId,
  };
}

/**
 * Revokes the presented refresh token family on explicit logout.
 */
export async function logoutUserSession({ rawRefreshToken }) {
  if (!rawRefreshToken) return;
  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!existing) return;

  await prisma.refreshToken.updateMany({
    where: { familyId: existing.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/**
 * Switches active organization for a user verified to hold membership in the target org.
 */
export async function switchOrganization({ auth, targetOrganizationId }) {
  const membership = auth.memberships.find((m) => m.organizationId === targetOrganizationId);
  if (!membership) {
    throw new AppError(403, 'You do not belong to that organization', 'FORBIDDEN_TENANT');
  }

  const accessToken = signAccessToken({ sub: auth.user.id, orgId: targetOrganizationId });
  return {
    accessToken,
    organizationId: targetOrganizationId,
    session: sanitizeSessionPayload({
      user: auth.user,
      memberships: auth.memberships,
      activeOrganizationId: targetOrganizationId,
    }),
  };
}
