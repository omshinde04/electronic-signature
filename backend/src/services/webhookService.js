import crypto from 'node:crypto';
import net from 'node:net';
import { AuditActorType, WebhookDeliveryStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';
import { randomTokenHex } from '../utils/crypto.js';
import { encryptSecret, decryptSecret } from '../utils/secretCipher.js';
import { appendAuditEvent } from './auditService.js';

export const WEBHOOK_EVENT_TYPES = [
  'document.created',
  'document.sent',
  'document.viewed',
  'recipient.signed',
  'recipient.declined',
  'document.completed',
  'document.expired',
];

let webhookEnqueuer = null;

/**
 * Registers the BullMQ webhook delivery dispatcher callback (avoids circular imports).
 */
export function registerWebhookEnqueuer(fn) {
  webhookEnqueuer = fn;
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 127) return true;
  if (parts[0] === 0) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  return false;
}

/**
 * Validates outbound webhook URLs and blocks SSRF targets (cloud metadata, private/loopback IPs).
 */
export function validateWebhookUrl(rawUrl, { allowLocalhost = env.NODE_ENV !== 'production' } = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(422, 'Webhook URL must be a valid URL', 'INVALID_WEBHOOK_URL');
  }

  const isProd = !allowLocalhost;
  if (isProd && parsed.protocol !== 'https:') {
    throw new AppError(422, 'Production webhook URLs must use HTTPS', 'INVALID_WEBHOOK_URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError(422, 'Webhook URL protocol must be HTTP or HTTPS', 'INVALID_WEBHOOK_URL');
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopbackHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';

  if (isLoopbackHost) {
    if (!allowLocalhost) {
      throw new AppError(422, 'Loopback webhook URLs are blocked', 'SSRF_BLOCKED');
    }
    return parsed.toString();
  }

  if (host === 'metadata.google.internal' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new AppError(422, 'Internal hostnames are blocked for webhooks', 'SSRF_BLOCKED');
  }

  if (net.isIPv4(host) && isPrivateIpv4(host)) {
    throw new AppError(422, 'Private or reserved IPv4 addresses are blocked for webhooks', 'SSRF_BLOCKED');
  }

  if (net.isIPv6(host)) {
    const lower = host.toLowerCase();
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      throw new AppError(422, 'Private or link-local IPv6 addresses are blocked', 'SSRF_BLOCKED');
    }
  }

  return parsed.toString();
}

/**
 * Computes `t=<unix>,v1=<hmac_sha256>` signature header over `<timestamp>.<rawJsonBody>`.
 */
export function signWebhookPayload(secret, rawBody, timestampSec = Math.floor(Date.now() / 1000)) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

export async function listWebhookEndpoints(organizationId) {
  return prisma.webhookEndpoint.findMany({
    where: { organizationId },
    select: {
      id: true,
      url: true,
      description: true,
      events: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Creates a webhook endpoint with AES-256-GCM encrypted secret, returning plaintext secret once.
 */
export async function createWebhookEndpoint({
  organizationId,
  userId,
  actorLabel,
  url,
  description,
  events,
  ipAddress = null,
  userAgent = null,
}) {
  const safeUrl = validateWebhookUrl(url);
  const signingSecret = `whsec_${randomTokenHex(24)}`;
  const signingSecretEnc = encryptSecret(signingSecret);

  const endpoint = await prisma.$transaction(async (tx) => {
    const created = await tx.webhookEndpoint.create({
      data: {
        organizationId,
        createdById: userId,
        url: safeUrl,
        description: description || null,
        signingSecretEnc,
        events,
        isActive: true,
      },
      select: {
        id: true,
        url: true,
        description: true,
        events: true,
        isActive: true,
        createdAt: true,
      },
    });

    await appendAuditEvent(tx, {
      organizationId,
      actorType: AuditActorType.USER,
      actorId: userId,
      actorLabel,
      eventType: 'webhook_endpoint.created',
      ipAddress,
      userAgent,
      metadataJson: { url: safeUrl, events },
    });

    return created;
  });

  return { endpoint, signingSecret };
}

export async function updateWebhookEndpoint({ organizationId, endpointId, isActive, events }) {
  const existing = await prisma.webhookEndpoint.findFirst({
    where: { id: endpointId, organizationId },
  });
  if (!existing) {
    throw new AppError(404, 'Webhook endpoint not found', 'WEBHOOK_NOT_FOUND');
  }

  return prisma.webhookEndpoint.update({
    where: { id: existing.id },
    data: {
      ...(typeof isActive === 'boolean' ? { isActive } : {}),
      ...(Array.isArray(events) ? { events } : {}),
    },
    select: {
      id: true,
      url: true,
      description: true,
      events: true,
      isActive: true,
      updatedAt: true,
    },
  });
}

export async function deleteWebhookEndpoint({ organizationId, endpointId }) {
  const existing = await prisma.webhookEndpoint.findFirst({
    where: { id: endpointId, organizationId },
  });
  if (!existing) {
    throw new AppError(404, 'Webhook endpoint not found', 'WEBHOOK_NOT_FOUND');
  }
  await prisma.webhookEndpoint.delete({ where: { id: existing.id } });
}

export async function listWebhookDeliveries(organizationId) {
  return prisma.webhookDelivery.findMany({
    where: { organizationId },
    include: {
      webhookEndpoint: { select: { id: true, url: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

/**
 * Persists WebhookDelivery records for matching active endpoints and enqueues async delivery.
 */
export async function emitWebhookEvent({
  organizationId,
  documentId = null,
  eventType,
  data = {},
}) {
  const endpoints = await prisma.webhookEndpoint.findMany({
    where: {
      organizationId,
      isActive: true,
      events: { has: eventType },
    },
  });

  if (endpoints.length === 0) return [];

  const createdDeliveries = [];
  for (const endpoint of endpoints) {
    const eventId = `evt_${crypto.randomUUID().replace(/-/g, '')}`;
    const payloadJson = {
      id: eventId,
      event: eventType,
      createdAt: new Date().toISOString(),
      organizationId,
      documentId,
      data,
    };

    const delivery = await prisma.webhookDelivery.create({
      data: {
        organizationId,
        webhookEndpointId: endpoint.id,
        documentId,
        eventId,
        eventType,
        payloadJson,
        status: WebhookDeliveryStatus.PENDING,
      },
    });
    createdDeliveries.push(delivery);

    if (webhookEnqueuer) {
      await webhookEnqueuer(delivery.id);
    }
  }

  return createdDeliveries;
}

/**
 * Executes a single HTTP POST webhook delivery attempt with HMAC-SHA256 signature and backoff state.
 */
export async function deliverWebhookAttempt(deliveryId) {
  const delivery = await prisma.webhookDelivery.findUnique({
    where: { id: deliveryId },
    include: { webhookEndpoint: true },
  });

  if (!delivery || !delivery.webhookEndpoint) return null;
  if (delivery.status === WebhookDeliveryStatus.DELIVERED) return delivery;

  const secret = decryptSecret(delivery.webhookEndpoint.signingSecretEnc);
  const rawBody = JSON.stringify(delivery.payloadJson);
  const signatureHeader = signWebhookPayload(secret, rawBody);
  const nextAttempt = delivery.attemptCount + 1;

  try {
    const response = await fetch(delivery.webhookEndpoint.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Event': delivery.eventType,
        'X-Webhook-Delivery': delivery.eventId,
        'X-Webhook-Signature': signatureHeader,
      },
      body: rawBody,
      signal: AbortSignal.timeout(5000),
    });

    const snippet = (await response.text().catch(() => '')).slice(0, 500);

    if (response.ok) {
      return prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: WebhookDeliveryStatus.DELIVERED,
          attemptCount: nextAttempt,
          httpStatus: response.status,
          responseBodySnippet: snippet || null,
          lastError: null,
          deliveredAt: new Date(),
          nextRetryAt: null,
        },
      });
    }

    const exhausted = nextAttempt >= delivery.maxAttempts;
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: exhausted ? WebhookDeliveryStatus.FAILED : WebhookDeliveryStatus.RETRYING,
        attemptCount: nextAttempt,
        httpStatus: response.status,
        responseBodySnippet: snippet || null,
        lastError: `HTTP ${response.status}`,
        nextRetryAt: exhausted ? null : new Date(Date.now() + 2000 * Math.pow(2, nextAttempt)),
      },
    });
    throw new Error(`Webhook receiver returned HTTP ${response.status}`);
  } catch (err) {
    if (!err.message.startsWith('Webhook receiver returned')) {
      const exhausted = nextAttempt >= delivery.maxAttempts;
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: exhausted ? WebhookDeliveryStatus.FAILED : WebhookDeliveryStatus.RETRYING,
          attemptCount: nextAttempt,
          lastError: err.message.slice(0, 300),
          nextRetryAt: exhausted ? null : new Date(Date.now() + 2000 * Math.pow(2, nextAttempt)),
        },
      });
    }
    throw err;
  }
}

/**
 * Triggers a manual retry for a failed or retrying webhook delivery (tenant-isolated).
 */
export async function retryWebhookDelivery({ organizationId, deliveryId }) {
  const delivery = await prisma.webhookDelivery.findFirst({
    where: { id: deliveryId, organizationId },
  });
  if (!delivery) {
    throw new AppError(404, 'Webhook delivery record not found', 'DELIVERY_NOT_FOUND');
  }
  if (delivery.status === WebhookDeliveryStatus.DELIVERED) {
    throw new AppError(409, 'Webhook was already delivered successfully', 'ALREADY_DELIVERED');
  }

  await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: {
      status: WebhookDeliveryStatus.PENDING,
      maxAttempts: delivery.attemptCount + 3,
    },
  });

  if (webhookEnqueuer) {
    await webhookEnqueuer(delivery.id);
  }
  return prisma.webhookDelivery.findUnique({ where: { id: delivery.id } });
}
