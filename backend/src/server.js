import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './config/prisma.js';
import { closeRedisConnections } from './config/redis.js';
import { startWorkers, stopWorkers } from './queues/workerManager.js';
import { expireOverdueDocuments } from './services/workflowService.js';
import { logger } from './utils/logger.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`${env.APP_NAME} API listening on port ${env.PORT}`, {
    env: env.NODE_ENV,
  });
  startWorkers({
    onExpireSweep: () => expireOverdueDocuments(),
  }).catch((err) => {
    logger.error('Failed to start BullMQ workers', { message: err.message });
  });
});

async function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down gracefully`);
  server.close(async () => {
    try {
      await stopWorkers();
      await prisma.$disconnect();
      await closeRedisConnections();
      logger.info('Workers, database, and Redis connections closed');
      process.exit(0);
    } catch (err) {
      logger.error('Error during graceful shutdown', { message: err.message });
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
