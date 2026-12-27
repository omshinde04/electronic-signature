import http from 'node:http';
import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';
import { storageAdapter } from '../src/adapters/storageAdapter.js';
import * as emailAdapterModule from '../src/adapters/emailAdapter.js';
import { validateWebhookUrl } from '../src/services/webhookService.js';

const app = createApp();

function verifyReceivedSignature(secret, header, rawBody) {
  const parts = Object.fromEntries(
    String(header || '')
      .split(',')
      .map((kv) => kv.split('='))
  );
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${parts.t}.${rawBody}`)
    .digest('hex');
  return expected === parts.v1;
}

describe('Module 7 — REST API v1, Scoped API Keys, SSRF Guard & HMAC Webhooks', () => {
  const runId = Date.now();
  const ownerEmail = `dev-owner-${runId}@example.com`;
  const otherOrgEmail = `dev-other-${runId}@example.com`;
  const password = 'Password123!';
  const createdOrgIds = [];

  let ownerAgent;
  let otherAgent;
  let ndaTemplateId;

  let receiverServer;
  let receiverUrl;
  let receiverShouldFail = false;
  const receivedWebhooks = [];

  beforeAll(async () => {
    vi.spyOn(emailAdapterModule, 'sendSigningInvitationEmail').mockImplementation(async () => ({
      provider: 'test-spy',
      accepted: true,
    }));

    receiverServer = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        if (receiverShouldFail) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false }));
          return;
        }
        receivedWebhooks.push({
          headers: req.headers,
          rawBody,
          parsed: JSON.parse(rawBody),
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ received: true }));
      });
    });

    await new Promise((resolve) => {
      receiverServer.listen(0, '127.0.0.1', () => {
        const { port } = receiverServer.address();
        receiverUrl = `http://127.0.0.1:${port}/webhook`;
        resolve();
      });
    });

    ownerAgent = request.agent(app);
    const regA = await ownerAgent.post('/api/auth/register').send({
      fullName: 'Dev Owner',
      email: ownerEmail,
      password,
      organizationName: `Dev Org ${runId}`,
    });
    createdOrgIds.push(regA.body.data.activeOrganization.id);

    otherAgent = request.agent(app);
    const regB = await otherAgent.post('/api/auth/register').send({
      fullName: 'Other Dev Owner',
      email: otherOrgEmail,
      password,
      organizationName: `Other Dev Org ${runId}`,
    });
    createdOrgIds.push(regB.body.data.activeOrganization.id);

    const tplRes = await ownerAgent.get('/api/templates');
    ndaTemplateId = tplRes.body.data.find((t) => t.name.includes('NDA')).id;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (receiverServer) {
      await new Promise((resolve) => receiverServer.close(resolve));
    }

    const dbFiles = await prisma.documentFile.findMany({
      where: { organizationId: { in: createdOrgIds } },
      select: { storageKey: true },
    });
    for (const f of dbFiles) {
      if (f.storageKey) await storageAdapter.deleteObject(f.storageKey);
    }
    await prisma.webhookDelivery.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.webhookEndpoint.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.apiKey.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.completionCertificate.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.auditEvent.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.signatureRecord.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.documentFile.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.document.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.user.deleteMany({ where: { email: { in: [ownerEmail, otherOrgEmail] } } });
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('blocks SSRF targets in production validation rules', () => {
    expect(() =>
      validateWebhookUrl('https://169.254.169.254/latest/meta-data', { allowLocalhost: false })
    ).toThrow(/blocked/i);
    expect(() =>
      validateWebhookUrl('http://169.254.169.254/latest/meta-data', { allowLocalhost: true })
    ).toThrow(/blocked/i);
    expect(() =>
      validateWebhookUrl('https://192.168.1.50/hook', { allowLocalhost: false })
    ).toThrow(/blocked/i);
    expect(() =>
      validateWebhookUrl('https://127.0.0.1/hook', { allowLocalhost: false })
    ).toThrow(/blocked/i);
    expect(() =>
      validateWebhookUrl('http://example.com/hook', { allowLocalhost: false })
    ).toThrow(/HTTPS/i);
  });

  it('supports scoped API keys, idempotent REST v1 creation, key revocation, and tenant isolation', async () => {
    const readOnlyRes = await ownerAgent.post('/api/developers/keys').send({
      name: 'Read Only Key',
      scopes: ['documents:read'],
    });
    expect(readOnlyRes.status).toBe(201);
    const readKey = readOnlyRes.body.data.rawKey;
    expect(readKey).toMatch(/^esig_live_/);

    // Read-only key cannot create documents
    const writeBlocked = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${readKey}`)
      .send({
        templateId: ndaTemplateId,
        title: 'Blocked Write',
      });
    expect(writeBlocked.status).toBe(403);
    expect(writeBlocked.body.error.code).toBe('INSUFFICIENT_API_SCOPE');

    // Create full read/write key
    const rwKeyRes = await ownerAgent.post('/api/developers/keys').send({
      name: 'Full Integration Key',
      scopes: ['documents:read', 'documents:write'],
    });
    const rwKey = rwKeyRes.body.data.rawKey;
    const rwKeyId = rwKeyRes.body.data.record.id;

    // Idempotent document creation
    const idemKey = `idem-${runId}`;
    const create1 = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${rwKey}`)
      .set('Idempotency-Key', idemKey)
      .send({
        templateId: ndaTemplateId,
        title: 'REST API NDA',
        fieldValues: { disclosing_party: 'K9Arobix' },
      });
    expect(create1.status).toBe(201);
    const docId = create1.body.data.id;

    const create2 = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${rwKey}`)
      .set('Idempotency-Key', idemKey)
      .send({
        templateId: ndaTemplateId,
        title: 'REST API NDA',
      });
    expect(create2.status).toBe(200);
    expect(create2.body.idempotentReplay).toBe(true);
    expect(create2.body.data.id).toBe(docId);

    // Other org's API key cannot access this document
    const otherKeyRes = await otherAgent.post('/api/developers/keys').send({
      name: 'Other Org Key',
      scopes: ['documents:read'],
    });
    const crossTenantRes = await request(app)
      .get(`/api/v1/documents/${docId}`)
      .set('Authorization', `Bearer ${otherKeyRes.body.data.rawKey}`);
    expect(crossTenantRes.status).toBe(404);

    // Revoke key and verify immediate rejection
    await ownerAgent.delete(`/api/developers/keys/${rwKeyId}`);
    const afterRevoke = await request(app)
      .get(`/api/v1/documents/${docId}`)
      .set('Authorization', `Bearer ${rwKey}`);
    expect(afterRevoke.status).toBe(401);
  });

  it('delivers HMAC-SHA256 signed webhooks on lifecycle events and handles retry on failure', async () => {
    const hookRes = await ownerAgent.post('/api/developers/webhooks').send({
      url: receiverUrl,
      description: 'Local test receiver',
      events: ['document.created', 'document.sent'],
    });
    expect(hookRes.status).toBe(201);
    const signingSecret = hookRes.body.data.signingSecret;
    expect(signingSecret).toMatch(/^whsec_/);

    // Encrypted secret is never exposed in GET list
    const listHooks = await ownerAgent.get('/api/developers/webhooks');
    expect(listHooks.body.data[0].signingSecretEnc).toBeUndefined();

    const keyRes = await ownerAgent.post('/api/developers/keys').send({
      name: 'Webhook Trigger Key',
      scopes: ['documents:read', 'documents:write'],
    });
    const apiKey = keyRes.body.data.rawKey;

    receivedWebhooks.length = 0;
    receiverShouldFail = false;

    const createAndSend = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${apiKey}`)
      .send({
        templateId: ndaTemplateId,
        title: 'Webhook Event NDA',
        signingMode: 'PARALLEL',
        sendImmediately: true,
        recipients: [
          {
            name: 'Webhook Signer',
            email: `wh-signer-${runId}@example.com`,
            authMethod: 'MAGIC_LINK',
            signatureMethod: 'TYPED',
          },
        ],
      });
    expect(createAndSend.status).toBe(201);
    expect(createAndSend.body.data.status).toBe('SENT');

    expect(receivedWebhooks.map((w) => w.parsed.event)).toEqual([
      'document.created',
      'document.sent',
    ]);

    for (const wh of receivedWebhooks) {
      expect(
        verifyReceivedSignature(signingSecret, wh.headers['x-webhook-signature'], wh.rawBody)
      ).toBe(true);
    }

    // Simulate failed webhook delivery then manual retry
    receiverShouldFail = true;
    receivedWebhooks.length = 0;

    await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${apiKey}`)
      .send({
        templateId: ndaTemplateId,
        title: 'Retry Test NDA',
      });

    const delivRes1 = await ownerAgent.get('/api/developers/webhooks/deliveries');
    const retrying = delivRes1.body.data.find(
      (d) => d.status === 'RETRYING' && d.eventType === 'document.created'
    );
    expect(retrying).toBeDefined();
    expect(retrying.httpStatus).toBe(500);

    receiverShouldFail = false;
    const retryRes = await ownerAgent.post(
      `/api/developers/webhooks/deliveries/${retrying.id}/retry`
    );
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.status).toBe('DELIVERED');
    expect(receivedWebhooks).toHaveLength(1);
  });
});
