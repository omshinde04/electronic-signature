import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';
import { storageAdapter } from '../src/adapters/storageAdapter.js';
import * as emailAdapterModule from '../src/adapters/emailAdapter.js';
import { expireOverdueDocuments } from '../src/services/workflowService.js';

const app = createApp();

// Valid 1x1 transparent PNG
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFElEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC';

function extractTokenFromEmail(emailArgs) {
  const match = /\/sign\/([a-f0-9]{64})/.exec(emailArgs.signingUrl || '');
  return match ? match[1] : null;
}

describe('Module 4 — Signing Workflows, Magic Links, SMS OTP & Signature Capture', () => {
  const runId = Date.now();
  const ownerEmail = `wf-owner-${runId}@example.com`;
  const password = 'Password123!';
  const sentEmails = [];
  const createdOrgIds = [];
  const storageKeysToClean = [];

  let ownerAgent;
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
    const reg = await ownerAgent.post('/api/auth/register').send({
      fullName: 'Workflow Owner',
      email: ownerEmail,
      password,
      organizationName: `Workflow Org ${runId}`,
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
    const dbSigs = await prisma.signatureRecord.findMany({
      where: { organizationId: { in: createdOrgIds }, signatureStorageKey: { not: null } },
      select: { signatureStorageKey: true },
    });
    for (const f of dbFiles) {
      if (f.storageKey) await storageAdapter.deleteObject(f.storageKey);
    }
    for (const s of dbSigs) {
      if (s.signatureStorageKey) await storageAdapter.deleteObject(s.signatureStorageKey);
    }
    for (const key of storageKeysToClean) {
      if (key) await storageAdapter.deleteObject(key);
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
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('executes full sequential signing (drawn PNG + typed) and flattens COMPLETED PDF', async () => {
    const createRes = await ownerAgent.post('/api/documents/from-template').send({
      templateId: ndaTemplateId,
      title: 'Sequential NDA Deal',
      fieldValues: {
        disclosing_party: 'K9Arobix',
        receiving_party: 'Partner One',
        effective_date: '2026-12-28',
        jurisdiction: 'Mumbai, India',
      },
    });
    expect(createRes.status).toBe(201);
    const docId = createRes.body.data.id;

    const cfgRes = await ownerAgent.put(`/api/documents/${docId}/recipients`).send({
      signingMode: 'SEQUENTIAL',
      recipients: [
        {
          name: 'Signer One',
          email: `signer1-${runId}@example.com`,
          signingOrder: 1,
          authMethod: 'MAGIC_LINK',
          signatureMethod: 'DRAWN',
        },
        {
          name: 'Signer Two',
          email: `signer2-${runId}@example.com`,
          signingOrder: 2,
          authMethod: 'MAGIC_LINK',
          signatureMethod: 'TYPED',
        },
      ],
    });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.recipients).toHaveLength(2);

    sentEmails.length = 0;
    const sendRes = await ownerAgent.post(`/api/documents/${docId}/send`).send({});
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.status).toBe('SENT');

    // Only Signer 1 is invited initially in SEQUENTIAL mode
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe(`signer1-${runId}@example.com`);
    const token1 = extractTokenFromEmail(sentEmails[0]);
    expect(token1).toHaveLength(64);

    // Scanner-safe GET inspect does not consume token1
    const inspect1 = await request(app).get(`/api/signing/links/${token1}`);
    expect(inspect1.status).toBe(200);
    expect(inspect1.body.data.recipient.isEligibleToSign).toBe(true);

    // Signer 1 verifies link (single-use consumption + HTTP-only cookie)
    const signer1Agent = request.agent(app);
    const verify1 = await signer1Agent.post(`/api/signing/links/${token1}/verify`);
    expect(verify1.status).toBe(200);
    expect(verify1.headers['set-cookie'].some((c) => c.includes('arobix_signer='))).toBe(true);

    // Replaying same single-use magic link fails
    const replay1 = await request(app).post(`/api/signing/links/${token1}/verify`);
    expect(replay1.status).toBe(409);

    // Signer 1 streams PDF and submits drawn PNG signature
    const pdf1 = await signer1Agent.get('/api/signing/session/pdf');
    expect(pdf1.status).toBe(200);

    sentEmails.length = 0;
    const sign1 = await signer1Agent.post('/api/signing/session/sign').send({
      method: 'DRAWN',
      dataUrl: SAMPLE_PNG_DATA_URL,
      consentAccepted: true,
    });
    expect(sign1.status).toBe(200);
    expect(sign1.body.data.state.document.status).toBe('IN_PROGRESS');

    // Signer 2 automatically receives invitation now
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe(`signer2-${runId}@example.com`);
    const token2 = extractTokenFromEmail(sentEmails[0]);

    const signer2Agent = request.agent(app);
    const verify2 = await signer2Agent.post(`/api/signing/links/${token2}/verify`);
    expect(verify2.status).toBe(200);

    const sign2 = await signer2Agent.post('/api/signing/session/sign').send({
      method: 'TYPED',
      typedText: 'Signer Two',
      fontFamily: 'cursive',
      consentAccepted: true,
    });
    expect(sign2.status).toBe(200);
    expect(sign2.body.data.state.document.status).toBe('COMPLETED');
    expect(sign2.body.data.state.document.hasCompletedPdf).toBe(true);

    // Duplicate sign attempt rejected
    const dupSign = await signer2Agent.post('/api/signing/session/sign').send({
      method: 'TYPED',
      typedText: 'Signer Two',
      fontFamily: 'cursive',
      consentAccepted: true,
    });
    expect(dupSign.status).toBe(409);

    // Admin fetches final doc and confirms COMPLETED file is flattened & distinct
    const finalDoc = await ownerAgent.get(`/api/documents/${docId}`);
    expect(finalDoc.status).toBe(200);
    expect(finalDoc.body.data.status).toBe('COMPLETED');
    const completedFile = finalDoc.body.data.files.find((f) => f.fileType === 'COMPLETED');
    const preparedFile = finalDoc.body.data.files.find((f) => f.fileType === 'PREPARED');
    expect(completedFile).toBeDefined();
    expect(completedFile.sha256Hash).not.toBe(preparedFile.sha256Hash);

    for (const f of finalDoc.body.data.files) {
      storageKeysToClean.push(f.storageKey);
    }

    const completedStream = await ownerAgent
      .get(`/api/documents/${docId}/files/COMPLETED`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    const parsedFinal = await PDFDocument.load(completedStream.body);
    expect(parsedFinal.getForm().getFields()).toHaveLength(0);
  });

  it('enforces parallel signing with SMS OTP attempt limits and decline/expiry transitions', async () => {
    const docRes = await ownerAgent.post('/api/documents/from-template').send({
      templateId: ndaTemplateId,
      title: 'Parallel OTP Agreement',
      fieldValues: {
        disclosing_party: 'K9Arobix',
        receiving_party: 'Parallel Corp',
        effective_date: '2026-12-28',
        jurisdiction: 'Delhi',
      },
    });
    const docId = docRes.body.data.id;

    await ownerAgent.put(`/api/documents/${docId}/recipients`).send({
      signingMode: 'PARALLEL',
      recipients: [
        {
          name: 'OTP Signer',
          email: `otp-${runId}@example.com`,
          phone: '+919876543210',
          authMethod: 'MAGIC_LINK_AND_OTP',
          signatureMethod: 'TYPED',
        },
        {
          name: 'Decline Signer',
          email: `decline-${runId}@example.com`,
          authMethod: 'MAGIC_LINK',
          signatureMethod: 'DRAWN',
        },
      ],
    });

    sentEmails.length = 0;
    await ownerAgent.post(`/api/documents/${docId}/send`).send({});
    expect(sentEmails).toHaveLength(2);

    const otpToken = extractTokenFromEmail(
      sentEmails.find((e) => e.to === `otp-${runId}@example.com`)
    );
    const declineToken = extractTokenFromEmail(
      sentEmails.find((e) => e.to === `decline-${runId}@example.com`)
    );

    const otpAgent = request.agent(app);
    await otpAgent.post(`/api/signing/links/${otpToken}/verify`);

    // Cannot view PDF or sign before verifying OTP
    expect((await otpAgent.get('/api/signing/session/pdf')).status).toBe(403);

    const reqOtp1 = await otpAgent.post('/api/signing/session/otp/request');
    expect(reqOtp1.status).toBe(200);
    expect(reqOtp1.body.data._testOtp).toMatch(/^\d{6}$/);

    // 5 wrong attempts lock the challenge
    for (let i = 0; i < 4; i += 1) {
      const bad = await otpAgent.post('/api/signing/session/otp/verify').send({ code: '000000' });
      expect(bad.status).toBe(401);
    }
    const fifthBad = await otpAgent.post('/api/signing/session/otp/verify').send({ code: '000000' });
    expect(fifthBad.status).toBe(429);

    // Request fresh OTP and verify cleanly
    const reqOtp2 = await otpAgent.post('/api/signing/session/otp/request');
    const goodVerify = await otpAgent
      .post('/api/signing/session/otp/verify')
      .send({ code: reqOtp2.body.data._testOtp });
    expect(goodVerify.status).toBe(200);
    expect(goodVerify.body.data.recipient.otpVerified).toBe(true);

    // Other parallel signer declines -> terminates document
    const declineAgent = request.agent(app);
    await declineAgent.post(`/api/signing/links/${declineToken}/verify`);
    const declineRes = await declineAgent
      .post('/api/signing/session/decline')
      .send({ reason: 'Terms need revision' });
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.data.document.status).toBe('DECLINED');

    // First signer can no longer sign declined document
    const blockedSign = await otpAgent.post('/api/signing/session/sign').send({
      method: 'TYPED',
      typedText: 'OTP Signer',
      fontFamily: 'serif',
      consentAccepted: true,
    });
    expect(blockedSign.status).toBe(410);

    // Verify expiry sweep transitions overdue active documents
    const expDocRes = await ownerAgent.post('/api/documents/from-template').send({
      templateId: ndaTemplateId,
      title: 'Expiry Check Doc',
      fieldValues: {},
    });
    const expDocId = expDocRes.body.data.id;
    await ownerAgent.put(`/api/documents/${expDocId}/recipients`).send({
      signingMode: 'PARALLEL',
      recipients: [
        {
          name: 'Late Signer',
          email: `late-${runId}@example.com`,
          authMethod: 'MAGIC_LINK',
          signatureMethod: 'TYPED',
        },
      ],
    });
    await ownerAgent.post(`/api/documents/${expDocId}/send`).send({});
    await prisma.document.update({
      where: { id: expDocId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const expiredCount = await expireOverdueDocuments();
    expect(expiredCount).toBeGreaterThanOrEqual(1);
    const afterExp = await ownerAgent.get(`/api/documents/${expDocId}`);
    expect(afterExp.body.data.status).toBe('EXPIRED');

    for (const dId of [docId, expDocId]) {
      const files = await prisma.documentFile.findMany({ where: { documentId: dId } });
      for (const f of files) storageKeysToClean.push(f.storageKey);
    }
  });
});
