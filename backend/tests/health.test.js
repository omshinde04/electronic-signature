import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisConnections } from '../src/config/redis.js';

const app = createApp();

describe('Module 1 — Foundation Health & Error Handling', () => {
  afterAll(async () => {
    await prisma.$disconnect();
    await closeRedisConnections();
  });

  it('GET /health verifies PostgreSQL and Redis connectivity', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.checks.database).toBe('ok');
    expect(res.body.checks.redis).toBe('ok');
  });

  it('returns structured 404 JSON on unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
