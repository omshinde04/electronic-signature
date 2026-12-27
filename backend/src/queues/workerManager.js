import { Worker } from 'bullmq';
import { getQueue, getRedisClient } from '../config/redis.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import {
  sendSigningInvitationEmail,
  sendDocumentCompletedEmail,
} from '../adapters/emailAdapter.js';
import { smsAdapter } from '../adapters/smsAdapter.js';
import { deliverWebhookAttempt, registerWebhookEnqueuer } from '../services/webhookService.js';

export const NOTIFICATION_QUEUE = 'notifications';
export const MAINTENANCE_QUEUE = 'maintenance';
export const WEBHOOK_QUEUE = 'webhooks';

const activeWorkers = [];

async function processNotificationJob(job) {
  switch (job.name) {
    case 'SEND_SIGNING_INVITE':
    case 'SEND_REMINDER':
      return sendSigningInvitationEmail({
        ...job.data,
        isReminder: job.name === 'SEND_REMINDER',
      });
    case 'SEND_OTP_SMS':
      return smsAdapter.sendOtp(job.data);
    case 'SEND_DOCUMENT_COMPLETED':
      return sendDocumentCompletedEmail(job.data);
    default:
      logger.warn('Unknown notification job type', { name: job.name });
      return null;
  }
}

/**
 * Enqueues a notification job to BullMQ (or runs inline in Vitest test mode for determinism).
 */
export async function enqueueNotification(name, data, options = {}) {
  if (env.NODE_ENV === 'test') {
    await processNotificationJob({ name, data });
    return { inline: true };
  }

  const queue = getQueue(NOTIFICATION_QUEUE);
  return queue.add(name, data, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    ...options,
  });
}

/**
 * Enqueues an outbound webhook delivery job to BullMQ (or attempts inline in test mode).
 */
export async function enqueueWebhookDelivery(deliveryId) {
  if (env.NODE_ENV === 'test') {
    await deliverWebhookAttempt(deliveryId).catch((err) => {
      logger.warn('Test-mode inline webhook delivery failed', { deliveryId, message: err.message });
    });
    return { inline: true };
  }

  const queue = getQueue(WEBHOOK_QUEUE);
  return queue.add(
    'DELIVER_WEBHOOK',
    { deliveryId },
    {
      attempts: 5,
      backoff: { type: 'exponential', delay: 2000 },
    }
  );
}

registerWebhookEnqueuer(enqueueWebhookDelivery);

/**
 * Starts BullMQ workers for notifications, webhooks, and periodic document expiration sweeps.
 * @param {{ onExpireSweep: () => Promise<number> }} handlers
 */
export async function startWorkers({ onExpireSweep }) {
  if (env.NODE_ENV === 'test') return;

  const connection = getRedisClient();

  const notificationWorker = new Worker(
    NOTIFICATION_QUEUE,
    async (job) => processNotificationJob(job),
    { connection, prefix: env.QUEUE_PREFIX, concurrency: 5 }
  );

  notificationWorker.on('failed', (job, err) => {
    logger.error('Notification worker job failed', {
      jobId: job?.id,
      name: job?.name,
      message: err.message,
    });
  });

  const webhookWorker = new Worker(
    WEBHOOK_QUEUE,
    async (job) => deliverWebhookAttempt(job.data.deliveryId),
    { connection, prefix: env.QUEUE_PREFIX, concurrency: 5 }
  );

  webhookWorker.on('failed', (job, err) => {
    logger.warn('Webhook delivery attempt failed', {
      jobId: job?.id,
      deliveryId: job?.data?.deliveryId,
      message: err.message,
    });
  });

  const maintenanceWorker = new Worker(
    MAINTENANCE_QUEUE,
    async (job) => {
      if (job.name === 'EXPIRE_OVERDUE_DOCUMENTS' && onExpireSweep) {
        const count = await onExpireSweep();
        if (count > 0) {
          logger.info('Expired overdue documents', { count });
        }
      }
    },
    { connection, prefix: env.QUEUE_PREFIX, concurrency: 1 }
  );

  maintenanceWorker.on('failed', (job, err) => {
    logger.error('Maintenance worker job failed', {
      jobId: job?.id,
      message: err.message,
    });
  });

  const maintenanceQueue = getQueue(MAINTENANCE_QUEUE);
  await maintenanceQueue.add(
    'EXPIRE_OVERDUE_DOCUMENTS',
    {},
    {
      repeat: { every: 60 * 1000 },
      jobId: 'expire-overdue-documents-sweep',
    }
  );

  activeWorkers.push(notificationWorker, webhookWorker, maintenanceWorker);
  logger.info('BullMQ workers started', {
    queues: [NOTIFICATION_QUEUE, WEBHOOK_QUEUE, MAINTENANCE_QUEUE],
  });
}

/**
 * Gracefully shuts down active BullMQ workers.
 */
export async function stopWorkers() {
  for (const worker of activeWorkers) {
    await worker.close();
  }
  activeWorkers.length = 0;
}
