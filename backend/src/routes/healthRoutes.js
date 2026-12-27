import { Router } from 'express';
import { prisma } from '../config/prisma.js';
import { pingRedis } from '../config/redis.js';
import { env } from '../config/env.js';

const router = Router();

/**
 * GET /health
 * Verifies Express process, PostgreSQL database, and Redis readiness.
 */
router.get('/health', async (_req, res) => {
  const checks = {
    database: 'down',
    redis: 'down',
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = 'ok';
  } catch {
    checks.database = 'down';
  }

  try {
    const pong = await pingRedis();
    checks.redis = pong ? 'ok' : 'down';
  } catch {
    checks.redis = 'down';
  }

  const healthy = checks.database === 'ok' && checks.redis === 'ok';

  return res.status(healthy ? 200 : 503).json({
    success: healthy,
    service: env.APP_NAME,
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    checks,
    adapters: {
      storage: env.STORAGE_DRIVER,
      email: env.EMAIL_DRIVER,
      sms: env.SMS_DRIVER,
      esign: env.ESIGN_DRIVER,
      billing: env.BILLING_DRIVER,
    },
  });
});

export default router;
