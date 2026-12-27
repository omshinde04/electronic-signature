import { AuditActorType, PlanCode, SubscriptionStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import { getBillingAdapterStatus } from '../adapters/billingAdapter.js';
import { appendAuditEvent } from './auditService.js';

/**
 * Atomically verifies trial/subscription validity and monthly document quota,
 * incrementing docsUsedInPeriod inside the caller's Prisma transaction.
 */
export async function assertAndConsumeDocumentQuota(tx, organizationId) {
  await tx.$queryRaw`SELECT id FROM "OrganizationSubscription" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;

  const sub = await tx.organizationSubscription.findUnique({
    where: { organizationId },
    include: { plan: true },
  });

  if (!sub) {
    throw new AppError(402, 'No active subscription found for organization', 'SUBSCRIPTION_MISSING');
  }

  const now = new Date();

  if (sub.status === SubscriptionStatus.TRIALING && sub.trialEndsAt && sub.trialEndsAt <= now) {
    await tx.organizationSubscription.update({
      where: { id: sub.id },
      data: { status: SubscriptionStatus.EXPIRED },
    });
    throw new AppError(
      402,
      'Your 14-day Free Trial has expired. Configure a paid Business Pro plan to send documents.',
      'TRIAL_EXPIRED'
    );
  }

  if (![SubscriptionStatus.TRIALING, SubscriptionStatus.ACTIVE].includes(sub.status)) {
    throw new AppError(
      402,
      `Subscription is ${sub.status}. Active subscription required to send documents.`,
      'SUBSCRIPTION_INACTIVE'
    );
  }

  if (sub.currentPeriodEnd <= now) {
    await tx.organizationSubscription.update({
      where: { id: sub.id },
      data: { status: SubscriptionStatus.EXPIRED },
    });
    throw new AppError(
      402,
      'Current billing period has ended. Renew subscription to continue.',
      'BILLING_PERIOD_ENDED'
    );
  }

  if (sub.docsUsedInPeriod >= sub.plan.monthlyDocLimit) {
    throw new AppError(
      402,
      `Monthly document limit (${sub.plan.monthlyDocLimit}) reached on ${sub.plan.name}. Upgrade to continue.`,
      'USAGE_LIMIT_REACHED'
    );
  }

  return tx.organizationSubscription.update({
    where: { id: sub.id },
    data: { docsUsedInPeriod: { increment: 1 } },
    include: { plan: true },
  });
}

/**
 * Returns subscription details, available plans, invoice history, and provider adapter state.
 */
export async function getBillingOverview(organizationId) {
  const [subscription, plans, invoices] = await Promise.all([
    prisma.organizationSubscription.findUnique({
      where: { organizationId },
      include: { plan: true },
    }),
    prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { priceInrPaise: 'asc' },
    }),
    prisma.billingInvoice.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 25,
    }),
  ]);

  return {
    subscription,
    plans,
    invoices,
    provider: getBillingAdapterStatus(),
  };
}

/**
 * Requests a checkout session for the PRO plan; never fakes payment success when provider keys are absent.
 */
export async function initiateProPlanCheckout(organizationId) {
  const provider = getBillingAdapterStatus();
  if (!provider.liveCheckoutAvailable) {
    throw new AppError(
      503,
      'Paid checkout requires live Razorpay or Stripe merchant credentials configured by the Client. Payment success is never simulated.',
      'BILLING_PROVIDER_UNCONFIGURED',
      { provider }
    );
  }

  const proPlan = await prisma.subscriptionPlan.findUnique({
    where: { code: PlanCode.PRO },
  });
  if (!proPlan) {
    throw new AppError(404, 'PRO subscription plan is not configured', 'PLAN_NOT_FOUND');
  }

  return {
    organizationId,
    plan: proPlan,
    provider: provider.driver,
    status: 'AWAITING_PROVIDER_SDK_SESSION',
  };
}

/**
 * Applies a cryptographically verified payment provider webhook event (Razorpay / Stripe)
 * to activate or renew the organization's PRO subscription and record an invoice idempotently.
 */
export async function applyVerifiedBillingWebhook({
  providerName,
  eventType,
  organizationId,
  providerCustomerId = null,
  providerSubscriptionId = null,
  providerInvoiceId = null,
  amountPaise = 0,
  currency = 'INR',
}) {
  if (!organizationId) {
    throw new AppError(400, 'Missing organizationId in billing webhook metadata', 'INVALID_WEBHOOK_PAYLOAD');
  }

  const proPlan = await prisma.subscriptionPlan.findUnique({
    where: { code: PlanCode.PRO },
  });
  if (!proPlan) {
    throw new AppError(500, 'PRO plan not seeded', 'PLAN_MISSING');
  }

  return prisma.$transaction(async (tx) => {
    const sub = await tx.organizationSubscription.findUnique({
      where: { organizationId },
    });
    if (!sub) {
      throw new AppError(404, 'Organization subscription not found', 'SUBSCRIPTION_NOT_FOUND');
    }

    if (providerInvoiceId) {
      const existingInv = await tx.billingInvoice.findUnique({
        where: { providerInvoiceId },
      });
      if (existingInv) {
        return { duplicate: true, subscription: sub, invoice: existingInv };
      }
    }

    const now = new Date();
    const nextPeriodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    let nextStatus = sub.status;
    if (['subscription.activated', 'invoice.paid', 'customer.subscription.updated'].includes(eventType)) {
      nextStatus = SubscriptionStatus.ACTIVE;
    } else if (['subscription.halted', 'invoice.payment_failed'].includes(eventType)) {
      nextStatus = SubscriptionStatus.PAST_DUE;
    } else if (['subscription.cancelled', 'customer.subscription.deleted'].includes(eventType)) {
      nextStatus = SubscriptionStatus.CANCELED;
    }

    const updatedSub = await tx.organizationSubscription.update({
      where: { id: sub.id },
      data: {
        planId: nextStatus === SubscriptionStatus.ACTIVE ? proPlan.id : sub.planId,
        status: nextStatus,
        providerName,
        ...(providerCustomerId ? { providerCustomerId } : {}),
        ...(providerSubscriptionId ? { providerSubscriptionId } : {}),
        ...(nextStatus === SubscriptionStatus.ACTIVE
          ? { currentPeriodStart: now, currentPeriodEnd: nextPeriodEnd, docsUsedInPeriod: 0 }
          : {}),
      },
      include: { plan: true },
    });

    let invoice = null;
    if (providerInvoiceId) {
      invoice = await tx.billingInvoice.create({
        data: {
          organizationId,
          subscriptionId: sub.id,
          providerInvoiceId,
          amountPaise: amountPaise || proPlan.priceInrPaise,
          currency,
          status: nextStatus === SubscriptionStatus.ACTIVE ? 'PAID' : 'FAILED',
          paidAt: nextStatus === SubscriptionStatus.ACTIVE ? now : null,
        },
      });
    }

    await appendAuditEvent(tx, {
      organizationId,
      actorType: AuditActorType.BILLING_PROVIDER,
      actorLabel: providerName,
      eventType: `billing.${eventType}`,
      metadataJson: {
        providerInvoiceId,
        nextStatus,
        planCode: updatedSub.plan.code,
      },
    });

    return { duplicate: false, subscription: updatedSub, invoice };
  });
}
