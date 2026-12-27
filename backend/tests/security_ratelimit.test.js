import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';
import { S3PrivateStorageAdapter } from '../src/adapters/storageAdapter.js';
import { BrevoApiEmailAdapter, parseSenderIdentity } from '../src/adapters/emailAdapter.js';

const app = createApp();

describe('Module 9 — Security Controls, Rate Limiting, CORS & Auth Guards', () => {
  afterAll(async () => {
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('blocks unauthenticated access across all protected routes', async () => {
    const protectedRequests = [
      request(app).get('/api/auth/me'),
      request(app).get('/api/org'),
      request(app).get('/api/org/members'),
      request(app).get('/api/templates'),
      request(app).get('/api/documents'),
      request(app).get('/api/dashboard'),
      request(app).get('/api/billing'),
      request(app).get('/api/developers/keys'),
      request(app).get('/api/developers/webhooks'),
      request(app).get('/api/esign/status'),
      request(app).get('/api/v1/documents'),
      request(app).get('/api/signing/session'),
    ];

    const responses = await Promise.all(protectedRequests);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    }
  });

  it('sets Helmet security headers and rejects disallowed CORS origins', async () => {
    const healthRes = await request(app).get('/health');
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['x-frame-options']).toBe('SAMEORIGIN');

    const blockedCors = await request(app)
      .get('/health')
      .set('Origin', 'https://evil-attacker.example.com');
    expect(blockedCors.status).toBe(500);
  });

  it('enforces Redis-backed rate limiting when request threshold is exceeded', async () => {
    const ipHeader = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    let hit429 = false;

    for (let i = 0; i < 22; i += 1) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('x-test-rate-limit', 'enforce')
        .set('x-forwarded-for', ipHeader)
        .send({
          email: 'nobody@example.com',
          password: 'WrongPassword1!',
        });
      if (res.status === 429) {
        hit429 = true;
        expect(res.body.error.code).toBe('RATE_LIMITED');
        break;
      }
    }

    expect(hit429).toBe(true);
  });

  it('validates S3PrivateStorageAdapter path safety, uploads, and missing-config guards', async () => {
    const unconfigured = new S3PrivateStorageAdapter({
      bucket: '',
      accessKeyId: '',
      secretAccessKey: '',
    });
    await expect(
      unconfigured.putObject({ key: 'docs/test.pdf', buffer: Buffer.from('%PDF-1.7') })
    ).rejects.toMatchObject({ statusCode: 503, code: 'STORAGE_NOT_CONFIGURED' });

    const sentCommands = [];
    const mockClient = {
      async send(cmd) {
        sentCommands.push(cmd);
        if (cmd.constructor.name === 'GetObjectCommand') {
          const err = new Error('NoSuchKey');
          err.name = 'NoSuchKey';
          throw err;
        }
        return {};
      },
    };
    const mockedS3 = new S3PrivateStorageAdapter({
      bucket: 'arobix-private',
      accessKeyId: 'test',
      secretAccessKey: 'test',
      client: mockClient,
    });

    await expect(
      mockedS3.putObject({ key: '../escape.pdf', buffer: Buffer.from('bad') })
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN_STORAGE_PATH' });

    const stored = await mockedS3.putObject({
      key: '/docs/org-1/doc-1/original.pdf',
      buffer: Buffer.from('%PDF-1.7-demo'),
    });
    expect(stored.storageKey).toBe('docs/org-1/doc-1/original.pdf');
    expect(stored.sha256Hash).toHaveLength(64);
    expect(sentCommands[0].input.Bucket).toBe('arobix-private');

    await expect(mockedS3.getObjectBuffer('docs/org-1/missing.pdf')).rejects.toMatchObject({
      statusCode: 404,
      code: 'FILE_NOT_FOUND',
    });
  });

  it('dispatches transactional emails over HTTPS via BrevoApiEmailAdapter', async () => {
    expect(parseSenderIdentity('Arobix Sign <sender@example.com>', 'Fallback')).toEqual({
      name: 'Arobix Sign',
      email: 'sender@example.com',
    });

    const requests = [];
    const adapter = new BrevoApiEmailAdapter({
      apiKey: 'xkeysib-test-key',
      emailFrom: 'sender@example.com',
      appName: 'Arobix Sign',
      fetchFn: async (url, init) => {
        requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return {
          ok: true,
          json: async () => ({ messageId: '<msg-123@brevo>' }),
        };
      },
    });

    const result = await adapter.send({
      to: 'signer@example.com',
      recipientName: 'Test Signer',
      subject: 'Sign NDA',
      html: '<p>Sign</p>',
      text: 'Sign',
    });

    expect(result).toEqual({ provider: 'brevo', messageId: '<msg-123@brevo>' });
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(requests[0].headers['api-key']).toBe('xkeysib-test-key');
    expect(requests[0].body.to[0]).toEqual({ email: 'signer@example.com', name: 'Test Signer' });
  });
});
