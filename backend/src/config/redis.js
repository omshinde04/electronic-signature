import IORedis from 'ioredis';
import { Queue } from 'bullmq';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let redisClient = null;
const queues = new Map();

/**
 * Returns a shared IORedis client configured for BullMQ and rate limiting.
 */
export function getRedisClient() {
  if (!redisClient) {
    redisClient = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    redisClient.on('error', (err) => {
      logger.error('Redis connection error', { message: err.message });
    });
  }
  return redisClient;
}

/**
 * Returns or creates a named BullMQ Queue backed by Redis.
 * @param {string} name
 */
export function getQueue(name) {
  if (!queues.has(name)) {
    const queue = new Queue(name, {
      connection: getRedisClient(),
      prefix: env.QUEUE_PREFIX,
      defaultJobOptions: {
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 500 },
      },
    });
    queues.set(name, queue);
  }
  return queues.get(name);
}

/**
 * Checks live Redis responsiveness for health probes.
 */
export async function pingRedis() {
  const client = getRedisClient();
  if (client.status === 'wait') {
    await client.connect();
  }
  const pong = await client.ping();
  return pong === 'PONG';
}

/**
 * Gracefully closes all BullMQ queues and the shared Redis connection.
 */
export async function closeRedisConnections() {
  for (const queue of queues.values()) {
    await queue.close();
  }
  queues.clear();

  if (redisClient && redisClient.status !== 'end') {
    await redisClient.quit();
    redisClient = null;
  }
}
