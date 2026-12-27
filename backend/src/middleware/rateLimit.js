import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { getRedisClient } from '../config/redis.js';
import { env } from '../config/env.js';

/**
 * Creates a Redis-backed rate limiter middleware with structured 429 JSON responses.
 */
export function createRateLimiter({ prefix, windowMs, max, skipInTest = true }) {
  const client = getRedisClient();

  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => skipInTest && env.NODE_ENV === 'test' && req.headers['x-test-rate-limit'] !== 'enforce',
    store: new RedisStore({
      prefix: `rl:${prefix}:`,
      sendCommand: async (...args) => {
        if (client.status === 'wait') {
          await client.connect();
        }
        return client.call(...args);
      },
    }),
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please try again shortly.',
        },
      });
    },
  });
}
