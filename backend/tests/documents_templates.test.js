import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';
import { storageAdapter } from '../src/adapters/storageAdapter.js';

const app = createApp();

describe('Module 3 — Private Storage, PDF Upload, Pre-Built Templates & Field Population', () => {
  const runId = Date.now();
  const orgAEmail = `doc-owner-a-${runId}@example.com`;
  const orgBEmail = `doc-owner-b-${runId}@example.com`;
  const viewerEmail = `doc-viewer-a-${runId}@example.com`;
  const password = 'Password123!';

  const createdOrgIds = [];
  const createdStorageKeys = [];
  let agentA;
  let agentB;
  let viewerAgent;
  let templateDocId;
  let uploadedDocId;

  beforeAll(async () => {
    agentA = request.agent(app);
    agentB = request.agent(app);
    viewerAgent = request.agent(app);

    const regA = await agentA.post('/api/auth/register').send({
      fullName: 'Owner A',
      email: orgAEmail,
      password,
      organizationName: `Doc Org A ${runId}`,
    });
    createdOrgIds.push(regA.body.data.activeOrganization.id);

    await agentA.post('/api/org/members').send({
      fullName: 'Viewer A',
      email: viewerEmail,
      password,
      role: 'VIEWER',
    });
    await viewerAgent.post('/api/auth/login').send({ email: viewerEmail, password });

    const regB = await agentB.post('/api/auth/register').send({
      fullName: 'Owner B',
      email: orgBEmail,
      password,
      organizationName: `Doc Org B ${runId}`,
    });
    createdOrgIds.push(regB.body.data.activeOrganization.id);
  });

  afterAll(async () => {
    for (const key of createdStorageKeys) {
      if (key) await storageAdapter.deleteObject(key);
    }
    await prisma.completionCertificate.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.auditEvent.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.documentFile.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.document.deleteMany({
      where: { organizationId: { in: createdOrgIds } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: [orgAEmail, orgBEmail, viewerEmail] } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: createdOrgIds } },
    });
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('lists pre-built AcroForm templates and populates fillable fields into a separate PREPARED PDF', async () => {
    const listRes = await agentA.get('/api/templates');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.length).toBeGreaterThanOrEqual(2);

    const ndaTemplate = listRes.body.data.find((t) => t.name.includes('NDA'));
    expect(ndaTemplate).toBeDefined();

    const createRes = await agentA.post('/api/documents/from-template').send({
      templateId: ndaTemplate.id,
      title: 'K9Arobix Vendor NDA',
      message: 'Please review and sign',
      fieldValues: {
        disclosing_party: 'K9Arobix',
        receiving_party: 'Acme Partner LLP',
        effective_date: '2026-12-28',
        jurisdiction: 'Pune, India',
      },
    });

    expect(createRes.status).toBe(201);
    const doc = createRes.body.data;
    templateDocId = doc.id;

    const origFile = doc.files.find((f) => f.fileType === 'ORIGINAL');
    const prepFile = doc.files.find((f) => f.fileType === 'PREPARED');
    expect(origFile).toBeDefined();
    expect(prepFile).toBeDefined();
    expect(origFile.sha256Hash).not.toBe(prepFile.sha256Hash);
    createdStorageKeys.push(origFile.storageKey, prepFile.storageKey);

    // Verify populated AcroForm field inside the streamed PREPARED PDF
    const pdfRes = await agentA
      .get(`/api/documents/${doc.id}/files/PREPARED`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');

    const loadedPdf = await PDFDocument.load(pdfRes.body);
    const form = loadedPdf.getForm();
    expect(form.getTextField('receiving_party').getText()).toBe('Acme Partner LLP');
    expect(form.getTextField('jurisdiction').getText()).toBe('Pune, India');
  });

  it('validates uploaded PDF magic bytes, enforces RBAC on upload, and supports short-lived signed downloads', async () => {
    const fakePdf = Buffer.from('not-actually-a-pdf');
    const invalidRes = await agentA
      .post('/api/documents/upload')
      .field('title', 'Invalid Upload')
      .attach('file', fakePdf, { filename: 'fake.pdf', contentType: 'application/pdf' });
    expect(invalidRes.status).toBe(422);
    expect(invalidRes.body.error.code).toBe('INVALID_PDF_MAGIC');

    const validPdfDoc = await PDFDocument.create();
    validPdfDoc.addPage([400, 400]);
    const validBytes = Buffer.from(await validPdfDoc.save());

    // VIEWER cannot upload documents
    const viewerUpload = await viewerAgent
      .post('/api/documents/upload')
      .field('title', 'Viewer Blocked')
      .attach('file', validBytes, { filename: 'test.pdf', contentType: 'application/pdf' });
    expect(viewerUpload.status).toBe(403);

    // OWNER uploads valid PDF
    const uploadRes = await agentA
      .post('/api/documents/upload')
      .field('title', 'Custom Uploaded Contract')
      .attach('file', validBytes, { filename: 'contract.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(201);
    uploadedDocId = uploadRes.body.data.id;
    createdStorageKeys.push(uploadRes.body.data.files[0].storageKey);

    // VIEWER can read and generate short-lived signed download link
    const linkRes = await viewerAgent.post(
      `/api/documents/${uploadedDocId}/files/ORIGINAL/download-link`
    );
    expect(linkRes.status).toBe(200);
    expect(linkRes.body.data.downloadPath).toContain('/api/downloads/');

    const dlRes = await request(app).get(linkRes.body.data.downloadPath);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-type']).toContain('application/pdf');

    // Tampered token fails
    const badDl = await request(app).get(`${linkRes.body.data.downloadPath}tampered`);
    expect(badDl.status).toBe(401);
  });

  it('blocks cross-tenant access to documents and private files (IDOR prevention)', async () => {
    const getRes = await agentB.get(`/api/documents/${templateDocId}`);
    expect(getRes.status).toBe(404);

    const streamRes = await agentB.get(`/api/documents/${templateDocId}/files/PREPARED`);
    expect(streamRes.status).toBe(404);

    const linkRes = await agentB.post(
      `/api/documents/${templateDocId}/files/ORIGINAL/download-link`
    );
    expect(linkRes.status).toBe(404);
  });
});
