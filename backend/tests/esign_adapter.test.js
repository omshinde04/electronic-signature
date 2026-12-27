import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';
import { storageAdapter } from '../src/adapters/storageAdapter.js';
import * as emailAdapterModule from '../src/adapters/emailAdapter.js';

const app = createApp();

function extractToken(emailArgs) {
  const m = /\/sign\/([a-f0-9]{64})/.exec(emailArgs.signingUrl || '');
  return m ? m[1] : null;
}

describe('Module 8 — Aadhaar eSign CCA Adapter Boundary', () => {
  const runId = Date.now();
  const ownerEmail = `esign-owner-${runId}@example.com`;
  const password = 'Password123!';
  const sentEmails = [];
  const createdOrgIds = [];

  let ownerAgent;
  let ndaTemplateId;

  beforeAll(async () => {
    vi.spyOn(emailAdapterModule, 'sendSigningInvitationEmail').mockImplementation(async (args) => {
      sentEmails.push(args);
      return { provider: 'test-spy', accepted: true };
    });

    ownerAgent = request.agent(app);
    const reg = await ownerAgent.post('/api/auth/register').send({
      fullName: 'eSign Owner',
      email: ownerEmail,
      password,
      organizationName: `eSign Org ${runId}`,
    });
    createdOrgIds.push(reg.body.data.activeOrganization.id);

    const tplRes = await ownerAgent.get('/api/templates');
    ndaTemplateId = tplRes.body.data.find((t) => t.name.includes('NDA')).id;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    const dbFiles = await prisma.documentFile.findMany({
      where: { organizationId: { in: createdOrgIds } },
      select: { storageKey: true },
    });
    for (const f of dbFiles) {
      if (f.storageKey) await storageAdapter.deleteObject(f.storageKey);
    }
    await prisma.esignTransaction.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.auditEvent.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.documentFile.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.document.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('reports honest CCA onboarding requirements and refuses to fake Aadhaar eSign completion', async () => {
    const statusRes = await ownerAgent.get('/api/esign/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.driver).toBe('pending_onboarding');
    expect(statusRes.body.data.liveReady).toBe(false);
    expect(statusRes.body.data.onboardingRequirements.length).toBeGreaterThanOrEqual(4);

    const createRes = await ownerAgent.post('/api/documents/from-template').send({
      templateId: ndaTemplateId,
      title: 'Aadhaar Gated NDA',
      fieldValues: {},
    });
    const docId = createRes.body.data.id;

    await ownerAgent.put(`/api/documents/${docId}/recipients`).send({
      signingMode: 'PARALLEL',
      recipients: [
        {
          name: 'Aadhaar Signer',
          email: `aadhaar-${runId}@example.com`,
          authMethod: 'AADHAAR_ESIGN',
          signatureMethod: 'AADHAAR_ESIGN',
        },
      ],
    });

    sentEmails.length = 0;
    await ownerAgent.post(`/api/documents/${docId}/send`).send({});
    const token = extractToken(sentEmails[0]);

    const signerAgent = request.agent(app);
    await signerAgent.post(`/api/signing/links/${token}/verify`);

    // Drawn/typed signature MUST be rejected for an AADHAAR_ESIGN recipient
    const fakeDrawn = await signerAgent.post('/api/signing/session/sign').send({
      method: 'TYPED',
      typedText: 'Aadhaar Signer',
      fontFamily: 'serif',
      consentAccepted: true,
    });
    expect(fakeDrawn.status).toBe(422);
    expect(fakeDrawn.body.error.code).toBe('AADHAAR_ESIGN_REQUIRED');

    // Initiating Aadhaar eSign returns honest 503 pending onboarding
    const initRes = await signerAgent.post('/api/signing/session/esign/initiate');
    expect(initRes.status).toBe(503);
    expect(initRes.body.error.code).toBe('ESIGN_PROVIDER_ONBOARDING_REQUIRED');

    // Unverified provider callbacks are rejected cleanly
    const cbRes = await request(app)
      .post('/api/webhooks/esign/callback')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ txnRef: 'ESIGN-FAKE', status: 'SUCCESS' }));
    expect(cbRes.status).toBe(503);
  });
});
