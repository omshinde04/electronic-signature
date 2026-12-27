import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';

const app = createApp();

describe('Module 2 — Auth, Organizations, 4-Role RBAC & Tenant Isolation', () => {
  const testRunId = Date.now();
  const orgAOwnerEmail = `owner-a-${testRunId}@example.com`;
  const orgBOwnerEmail = `owner-b-${testRunId}@example.com`;
  const adminEmail = `admin-a-${testRunId}@example.com`;
  const viewerEmail = `viewer-a-${testRunId}@example.com`;
  const recipientEmail = `recipient-a-${testRunId}@example.com`;
  const strongPassword = 'Password123!';

  const createdOrgIds = [];
  const createdUserEmails = [
    orgAOwnerEmail,
    orgBOwnerEmail,
    adminEmail,
    viewerEmail,
    recipientEmail,
  ];

  let ownerAAgent;
  let ownerBAgent;
  let orgAId;
  let orgBId;
  let adminMemberId;
  let viewerMemberId;

  beforeAll(() => {
    ownerAAgent = request.agent(app);
    ownerBAgent = request.agent(app);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: createdUserEmails } },
    });
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({
        where: { id: { in: createdOrgIds } },
      });
    }
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('registers Org A Owner with HTTP-only cookies and auto-provisions TRIAL subscription', async () => {
    const res = await ownerAAgent.post('/api/auth/register').send({
      fullName: 'Alice Owner',
      email: orgAOwnerEmail,
      password: strongPassword,
      organizationName: `Org Alpha ${testRunId}`,
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.role).toBe('OWNER');
    expect(res.body.data.user.passwordHash).toBeUndefined();

    const setCookies = res.headers['set-cookie'] || [];
    expect(setCookies.some((c) => c.includes('arobix_access=') && c.includes('HttpOnly'))).toBe(true);
    expect(setCookies.some((c) => c.includes('arobix_refresh=') && c.includes('HttpOnly'))).toBe(true);

    orgAId = res.body.data.activeOrganization.id;
    createdOrgIds.push(orgAId);

    const orgRes = await ownerAAgent.get('/api/org');
    expect(orgRes.status).toBe(200);
    expect(orgRes.body.data.subscription.status).toBe('TRIALING');
    expect(orgRes.body.data.subscription.plan.code).toBe('TRIAL');
  });

  it('rejects invalid credentials with generic 401 and supports valid login + refresh rotation with reuse detection', async () => {
    const badLogin = await request(app).post('/api/auth/login').send({
      email: orgAOwnerEmail,
      password: 'WrongPassword1!',
    });
    expect(badLogin.status).toBe(401);

    const tempAgent = request.agent(app);
    const loginRes = await tempAgent.post('/api/auth/login').send({
      email: orgAOwnerEmail,
      password: strongPassword,
    });
    expect(loginRes.status).toBe(200);

    const initialCookies = loginRes.headers['set-cookie'];
    const oldRefreshCookie = initialCookies.find((c) => c.startsWith('arobix_refresh='));

    const refreshRes = await tempAgent.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);

    // Replaying the already-rotated refresh token must trigger family revocation
    const replayRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [oldRefreshCookie]);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('TOKEN_REUSE_DETECTED');
  });

  it('enforces 4-role RBAC (OWNER, ADMIN, VIEWER, RECIPIENT) and last-owner invariant', async () => {
    // Owner adds ADMIN, VIEWER, and RECIPIENT
    const addAdmin = await ownerAAgent.post('/api/org/members').send({
      fullName: 'Bob Admin',
      email: adminEmail,
      password: strongPassword,
      role: 'ADMIN',
    });
    expect(addAdmin.status).toBe(201);
    adminMemberId = addAdmin.body.data.id;

    const addViewer = await ownerAAgent.post('/api/org/members').send({
      fullName: 'Vera Viewer',
      email: viewerEmail,
      password: strongPassword,
      role: 'VIEWER',
    });
    expect(addViewer.status).toBe(201);
    viewerMemberId = addViewer.body.data.id;

    const addRecipient = await ownerAAgent.post('/api/org/members').send({
      fullName: 'Rita Recipient',
      email: recipientEmail,
      password: strongPassword,
      role: 'RECIPIENT',
    });
    expect(addRecipient.status).toBe(201);

    // Find Owner's memberId
    const membersRes = await ownerAAgent.get('/api/org/members');
    const ownerMember = membersRes.body.data.find((m) => m.role === 'OWNER');

    // Last OWNER cannot be demoted
    const demoteLastOwner = await ownerAAgent
      .patch(`/api/org/members/${ownerMember.id}`)
      .send({ role: 'ADMIN' });
    expect(demoteLastOwner.status).toBe(409);
    expect(demoteLastOwner.body.error.code).toBe('LAST_OWNER');

    // ADMIN login: cannot promote VIEWER to OWNER, CAN list members
    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({ email: adminEmail, password: strongPassword });

    const adminList = await adminAgent.get('/api/org/members');
    expect(adminList.status).toBe(200);

    const promoteAttempt = await adminAgent
      .patch(`/api/org/members/${viewerMemberId}`)
      .send({ role: 'OWNER' });
    expect(promoteAttempt.status).toBe(403);

    // VIEWER login: can list members, CANNOT add or delete members
    const viewerAgent = request.agent(app);
    await viewerAgent.post('/api/auth/login').send({ email: viewerEmail, password: strongPassword });

    expect((await viewerAgent.get('/api/org/members')).status).toBe(200);
    expect(
      (
        await viewerAgent.post('/api/org/members').send({
          fullName: 'Nope',
          email: `nope-${testRunId}@example.com`,
          password: strongPassword,
          role: 'VIEWER',
        })
      ).status
    ).toBe(403);

    // RECIPIENT login: can fetch /api/org summary, CANNOT list org members
    const recipientAgent = request.agent(app);
    await recipientAgent
      .post('/api/auth/login')
      .send({ email: recipientEmail, password: strongPassword });

    expect((await recipientAgent.get('/api/org')).status).toBe(200);
    expect((await recipientAgent.get('/api/org/members')).status).toBe(403);
  });

  it('prevents cross-tenant IDOR across organizations', async () => {
    const regB = await ownerBAgent.post('/api/auth/register').send({
      fullName: 'Bruno Owner B',
      email: orgBOwnerEmail,
      password: strongPassword,
      organizationName: `Org Beta ${testRunId}`,
    });
    expect(regB.status).toBe(201);
    orgBId = regB.body.data.activeOrganization.id;
    createdOrgIds.push(orgBId);

    // Org B Owner cannot spoof x-organization-id header to access Org A
    const headerSpoof = await ownerBAgent
      .get('/api/org/members')
      .set('x-organization-id', orgAId);
    expect(headerSpoof.status).toBe(403);
    expect(headerSpoof.body.error.code).toBe('FORBIDDEN_TENANT');

    // Org B Owner cannot modify or delete Org A's member ID
    const idorPatch = await ownerBAgent
      .patch(`/api/org/members/${adminMemberId}`)
      .send({ role: 'VIEWER' });
    expect(idorPatch.status).toBe(404);

    const idorDelete = await ownerBAgent.delete(`/api/org/members/${viewerMemberId}`);
    expect(idorDelete.status).toBe(404);
  });
});
