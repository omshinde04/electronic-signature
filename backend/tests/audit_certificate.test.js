import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';
import { storageAdapter } from '../src/adapters/storageAdapter.js';
import * as emailAdapterModule from '../src/adapters/emailAdapter.js';
import { verifyAuditChain } from '../src/services/auditService.js';

const app = createApp();

function extractToken(emailArgs) {
  const m = /\/sign\/([a-f0-9]{64})/.exec(emailArgs.signingUrl || '');
  return m ? m[1] : null;
}

describe('Module 5 — Append-Only Hash-Chained Audit Trail & Completion Certificate', () => {
  const runId = Date.now();
  const ownerEmail = `audit-owner-${runId}@example.com`;
  const otherOrgEmail = `audit-other-${runId}@example.com`;
  const password = 'Password123!';
  const sentEmails = [];
  const createdOrgIds = [];

  let ownerAgent;
  let otherAgent;
  let ndaTemplateId;

  beforeAll(async () => {
    vi.spyOn(emailAdapterModule, 'sendSigningInvitationEmail').mockImplementation(async (args) => {
      sentEmails.push(args);
      return { provider: 'test-spy', accepted: true };
    });
    vi.spyOn(emailAdapterModule, 'sendDocumentCompletedEmail').mockImplementation(async () => ({
      provider: 'test-spy',
      accepted: true,
    }));

    ownerAgent = request.agent(app);
    const regA = await ownerAgent.post('/api/auth/register').send({
      fullName: 'Audit Owner',
      email: ownerEmail,
      password,
      organizationName: `Audit Org ${runId}`,
    });
    createdOrgIds.push(regA.body.data.activeOrganization.id);

    otherAgent = request.agent(app);
    const regB = await otherAgent.post('/api/auth/register').send({
      fullName: 'Other Org',
      email: otherOrgEmail,
      password,
      organizationName: `Other Audit Org ${runId}`,
    });
    createdOrgIds.push(regB.body.data.activeOrganization.id);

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
    await prisma.completionCertificate.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.auditEvent.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.signatureRecord.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.documentFile.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.document.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.user.deleteMany({ where: { email: { in: [ownerEmail, otherOrgEmail] } } });
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('records hash-chained audit events across the lifecycle, generates a Completion Certificate PDF, and detects tampering', async () => {
    const createRes = await ownerAgent.post('/api/documents/from-template').send({
      templateId: ndaTemplateId,
      title: 'Audited NDA Contract',
      fieldValues: {
        disclosing_party: 'K9Arobix',
        receiving_party: 'Audit Corp',
        effective_date: '2026-12-28',
        jurisdiction: 'Mumbai',
      },
    });
    expect(createRes.status).toBe(201);
    const docId = createRes.body.data.id;

    await ownerAgent.put(`/api/documents/${docId}/recipients`).send({
      signingMode: 'PARALLEL',
      recipients: [
        {
          name: 'Audited Signer',
          email: `signer-${runId}@example.com`,
          authMethod: 'MAGIC_LINK',
          signatureMethod: 'TYPED',
        },
      ],
    });

    sentEmails.length = 0;
    await ownerAgent.post(`/api/documents/${docId}/send`).send({});
    const token = extractToken(sentEmails[0]);

    const signerAgent = request.agent(app);
    await signerAgent.post(`/api/signing/links/${token}/verify`);
    const signRes = await signerAgent.post('/api/signing/session/sign').send({
      method: 'TYPED',
      typedText: 'Audited Signer',
      fontFamily: 'serif',
      consentAccepted: true,
    });
    expect(signRes.status).toBe(200);
    expect(signRes.body.data.state.document.status).toBe('COMPLETED');

    // Fetch audit trail as Owner
    const auditRes = await ownerAgent.get(`/api/documents/${docId}/audit`);
    expect(auditRes.status).toBe(200);
    const { integrity, certificate, events } = auditRes.body.data;

    expect(integrity.valid).toBe(true);
    expect(integrity.brokenEventId).toBeNull();
    expect(events.map((e) => e.eventType)).toEqual([
      'document.created',
      'document.sent',
      'recipient.authenticated',
      'document.viewed',
      'recipient.signed',
      'document.completed',
      'certificate.generated',
    ]);
    const sentEvent = events.find((e) => e.eventType === 'document.sent');
    expect(sentEvent.metadataJson.invitedRecipients).toEqual([`signer-${runId}@example.com`]);

    expect(certificate).toBeDefined();
    expect(certificate.certificateNumber).toMatch(/^CERT-/);
    expect(certificate.originalDocSha256).toHaveLength(64);
    expect(certificate.completedDocSha256).toHaveLength(64);
    expect(certificate.certificatePdfSha256).toHaveLength(64);

    // Download Completion Certificate as Org Owner and as Signer
    const certDownloadOrg = await ownerAgent
      .get(`/api/documents/${docId}/files/CERTIFICATE`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(certDownloadOrg.status).toBe(200);
    expect(certDownloadOrg.headers['content-type']).toContain('application/pdf');
    const parsedCert = await PDFDocument.load(certDownloadOrg.body);
    expect(parsedCert.getPageCount()).toBeGreaterThanOrEqual(1);

    const certDownloadSigner = await signerAgent.get('/api/signing/session/certificate');
    expect(certDownloadSigner.status).toBe(200);

    // Cross-tenant IDOR check on audit endpoint
    const otherAudit = await otherAgent.get(`/api/documents/${docId}/audit`);
    expect(otherAudit.status).toBe(404);

    // Tamper detection check on audit hash chain
    const tamperedEvents = events.map((ev, idx) =>
      idx === 2 ? { ...ev, eventType: 'recipient.tampered' } : ev
    );
    const tamperResult = verifyAuditChain(tamperedEvents);
    expect(tamperResult.valid).toBe(false);
    expect(tamperResult.brokenEventId).toBe(events[2].id);
  });
});
