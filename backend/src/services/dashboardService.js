import { DocumentStatus, RecipientStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';

/**
 * Computes real PostgreSQL-backed metrics, subscription usage, recent documents,
 * and recent audit activity strictly scoped to the active organization.
 */
export async function getOrganizationDashboard(organizationId) {
  const [org, groupedDocs, totalRecipients, signedRecipients, recentDocuments, recentActivity] =
    await Promise.all([
      prisma.organization.findUnique({
        where: { id: organizationId },
        include: {
          subscription: {
            include: { plan: true },
          },
          _count: {
            select: { memberships: true },
          },
        },
      }),
      prisma.document.groupBy({
        by: ['status'],
        where: { organizationId },
        _count: { _all: true },
      }),
      prisma.recipient.count({
        where: { organizationId },
      }),
      prisma.recipient.count({
        where: { organizationId, status: RecipientStatus.SIGNED },
      }),
      prisma.document.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          title: true,
          status: true,
          signingMode: true,
          createdAt: true,
          _count: { select: { recipients: true } },
        },
      }),
      prisma.auditEvent.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
        take: 15,
        include: {
          document: { select: { id: true, title: true } },
        },
      }),
    ]);

  if (!org) {
    throw new AppError(404, 'Organization not found', 'NOT_FOUND');
  }

  const statusCounts = {
    DRAFT: 0,
    SENT: 0,
    IN_PROGRESS: 0,
    PENDING_PROVIDER: 0,
    COMPLETED: 0,
    DECLINED: 0,
    EXPIRED: 0,
  };

  let totalDocuments = 0;
  for (const row of groupedDocs) {
    statusCounts[row.status] = row._count._all;
    totalDocuments += row._count._all;
  }

  const pendingDocuments =
    statusCounts.SENT + statusCounts.IN_PROGRESS + statusCounts.PENDING_PROVIDER;

  const sub = org.subscription;
  const limit = sub?.plan?.monthlyDocLimit ?? 0;
  const used = sub?.docsUsedInPeriod ?? 0;

  return {
    organization: {
      id: org.id,
      name: org.name,
      slug: org.slug,
      memberCount: org._count.memberships,
    },
    metrics: {
      totalDocuments,
      pendingDocuments,
      inProgressDocuments: statusCounts.IN_PROGRESS,
      completedDocuments: statusCounts.COMPLETED,
      declinedDocuments: statusCounts.DECLINED,
      expiredDocuments: statusCounts.EXPIRED,
      draftDocuments: statusCounts.DRAFT,
      statusCounts,
      totalRecipients,
      signedRecipients,
    },
    subscription: sub
      ? {
          status: sub.status,
          planCode: sub.plan.code,
          planName: sub.plan.name,
          monthlyDocLimit: limit,
          docsUsedInPeriod: used,
          remainingDocs: Math.max(0, limit - used),
          trialEndsAt: sub.trialEndsAt,
          currentPeriodStart: sub.currentPeriodStart,
          currentPeriodEnd: sub.currentPeriodEnd,
        }
      : null,
    recentDocuments,
    recentActivity,
  };
}
