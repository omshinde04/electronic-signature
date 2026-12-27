import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';
import { storageAdapter } from '../src/adapters/storageAdapter.js';
import * as emailAdapterModule from '../src/adapters/emailAdapter.js';

const app = createApp();

describe('Module 6 — Admin Dashboard, Trial Quotas & Billing Webhooks', () => {
  const runId = Date.now();
  const ownerEmail = `bill-owner-${runId}@example.com`;
  const adminEmail = `bill-admin-${runId}@example.com`;
  const password = 'Password123!';
  const createdOrgIds = [];

  let ownerAgent;
  let adminAgent;
  let orgId;
  let ndaTemplateId;

  beforeAll(async () => {
    vi.spyOn(emailAdapterModule, 'sendSigningInvitationEmail').mockImplementation(async () => ({
      provider: 'test-spy',
      accepted: true,
    }));

    ownerAgent = request.agent(app);
    const reg = await ownerAgent.post('/api/auth/register').send({
      fullName: 'Billing Owner',
      email: ownerEmail,
      password,
      organizationName: `Billing Org ${runId}`,
    });
    orgId = reg.body.data.activeOrganization.id;
    createdOrgIds.push(orgId);

    await ownerAgent.post('/api/org/members').send({
      fullName: 'Billing Admin',
      email: adminEmail,
      password,
      role: 'ADMIN',
    });
    adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({ email: adminEmail, password });

    const tplRes = await ownerAgent.get('/api/templates');
    ndaTemplateId = tplRes.body.data.find((t) => t.name.includes('NDA')).id;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const dbFiles = await prisma.documentFile.findMany({
      where: { organizationId: { in: createdOrgIds } },
      select: { storageKey: true },
    });
    for (const f of dbFiles) {
      if (f.storageKey) await storageAdapter.deleteObject(f.storageKey);
    }
    await prisma.completionCertificate.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.auditEvent.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.signatureRecord.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.documentFile.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.document.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.user.deleteMany({ where: { email: { in: [ownerEmail, adminEmail] } } });
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('returns real DB-backed dashboard metrics and enforces TRIAL usage limits on document send', async () => {
    // Create and send 1 document
    const createRes = await ownerAgent.post('/api/documents/from-template').send({
      templateId: ndaTemplateId,
      title: 'Quota Doc 1',
      fieldValues: {},
    });
    const docId1 = createRes.body.data.id;

    await ownerAgent.put(`/api/documents/${docId1}/recipients`).send({
      signingMode: 'PARALLEL',
      recipients: [
        { name: 'Signer One', email: `q1-${runId}@example.com`, authMethod: 'MAGIC_LINK', signatureMethod: 'DRAWN' },
      ],
    });
    const send1 = await ownerAgent.post(`/api/documents/${docId1}/send`).send({});
    expect(send1.status).toBe(200);

    const dashRes = await ownerAgent.get('/api/dashboard');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.metrics.totalDocuments).toBe(1);
    expect(dashRes.body.data.metrics.pendingDocuments).toBe(1);
    expect(dashRes.body.data.subscription.docsUsedInPeriod).toBe(1);
    expect(dashRes.body.data.subscription.remainingDocs).toBe(9);
    expect(dashRes.body.data.recentActivity.length).toBeGreaterThanOrEqual(2);

    // Simulate reaching the 10-document TRIAL limit
    await prisma.organizationSubscription.update({
      where: { organizationId: orgId },
      data: { docsUsedInPeriod: 10 },
    });

    const createRes2 = await ownerAgent.post('/api/documents/from-template').send({
      templateId: ndaTemplateId,
      title: 'Quota Doc Over Limit',
      fieldValues: {},
    });
    const docId2 = createRes2.body.data.id;
    await ownerAgent.put(`/api/documents/${docId2}/recipients`).send({
      signingMode: 'PARALLEL',
      recipients: [
        { name: 'Signer Two', email: `q2-${runId}@example.com`, authMethod: 'MAGIC_LINK', signatureMethod: 'DRAWN' },
      ],
    });

    const blockedSend = await ownerAgent.post(`/api/documents/${docId2}/send`).send({});
    expect(blockedSend.status).toBe(402);
    expect(blockedSend.body.error.code).toBe('USAGE_LIMIT_REACHED');
  });

  it('enforces OWNER-only checkout, never fakes payment, and verifies raw-body Razorpay & Stripe webhooks', async () => {
    // ADMIN cannot call /api/billing/checkout (OWNER only)
    const adminCheckout = await adminAgent.post('/api/billing/checkout');
    expect(adminCheckout.status).toBe(403);

    // OWNER gets honest 503 when live provider keys are not configured
    const ownerCheckout = await ownerAgent.post('/api/billing/checkout');
    expect(ownerCheckout.status).toBe(503);
    expect(ownerCheckout.body.error.code).toBe('BILLING_PROVIDER_UNCONFIGURED');

    // Verify Razorpay raw-body HMAC signature verification
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_secret_123456';
    const rzpBody = JSON.stringify({
      event: 'subscription.activated',
      payload: {
        subscription: { entity: { id: 'sub_rzp_1', customer_id: 'cust_1', notes: { organizationId: orgId } } },
        payment: { entity: { id: 'pay_rzp_1', invoice_id: `inv_rzp_${runId}`, amount: 249900, currency: 'INR' } },
      },
    });
    const validRzpSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(rzpBody)
      .digest('hex');

    const badRzpRes = await request(app)
      .post('/api/webhooks/billing/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', 'invalid_sig')
      .send(rzpBody);
    expect(badRzpRes.status).toBe(401);

    const goodRzpRes = await request(app)
      .post('/api/webhooks/billing/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', validRzpSig)
      .send(rzpBody);
    expect(goodRzpRes.status).toBe(200);
    expect(goodRzpRes.body.data.subscription.plan.code).toBe('PRO');
    expect(goodRzpRes.body.data.subscription.status).toBe('ACTIVE');

    // Verify Stripe raw-body signature verification (v1 over timestamp.rawBody)
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret_123456';
    const ts = Math.floor(Date.now() / 1000);
    const stripeBody = JSON.stringify({
      id: `evt_stripe_${runId}`,
      type: 'invoice.paid',
      data: {
        object: {
          id: `in_stripe_${runId}`,
          customer: 'cus_stripe_1',
          subscription: 'sub_stripe_1',
          amount_paid: 249900,
          currency: 'inr',
          metadata: { organizationId: orgId },
        },
      },
    });
    const stripeSig = crypto
      .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
      .update(`${ts}.${stripeBody}`)
      .digest('hex');

    const goodStripeRes = await request(app)
      .post('/api/webhooks/billing/stripe')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', `t=${ts},v1=${stripeSig}`)
      .send(stripeBody);
    expect(goodStripeRes.status).toBe(200);

    const billingOverview = await ownerAgent.get('/api/billing');
    expect(billingOverview.status).toBe(200);
    expect(billingOverview.body.data.invoices).toHaveLength(2);
  });
});
