import { listApiKeys, createApiKey, revokeApiKey } from '../services/apiKeyService.js';
import {
  listWebhookEndpoints,
  createWebhookEndpoint,
  updateWebhookEndpoint,
  deleteWebhookEndpoint,
  listWebhookDeliveries,
  retryWebhookDelivery,
} from '../services/webhookService.js';

export async function listApiKeysController(req, res, next) {
  try {
    const keys = await listApiKeys(req.auth.organizationId);
    res.status(200).json({ success: true, data: keys });
  } catch (err) {
    next(err);
  }
}

export async function createApiKeyController(req, res, next) {
  try {
    const result = await createApiKey({
      organizationId: req.auth.organizationId,
      userId: req.auth.user.id,
      actorLabel: req.auth.user.email,
      name: req.body.name,
      scopes: req.body.scopes,
      expiresAt: req.body.expiresAt,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function revokeApiKeyController(req, res, next) {
  try {
    const revoked = await revokeApiKey({
      organizationId: req.auth.organizationId,
      userId: req.auth.user.id,
      actorLabel: req.auth.user.email,
      keyId: req.params.keyId,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(200).json({ success: true, data: revoked });
  } catch (err) {
    next(err);
  }
}

export async function listWebhooksController(req, res, next) {
  try {
    const endpoints = await listWebhookEndpoints(req.auth.organizationId);
    res.status(200).json({ success: true, data: endpoints });
  } catch (err) {
    next(err);
  }
}

export async function createWebhookController(req, res, next) {
  try {
    const result = await createWebhookEndpoint({
      organizationId: req.auth.organizationId,
      userId: req.auth.user.id,
      actorLabel: req.auth.user.email,
      url: req.body.url,
      description: req.body.description,
      events: req.body.events,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function updateWebhookController(req, res, next) {
  try {
    const updated = await updateWebhookEndpoint({
      organizationId: req.auth.organizationId,
      endpointId: req.params.endpointId,
      isActive: req.body.isActive,
      events: req.body.events,
    });
    res.status(200).json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function deleteWebhookController(req, res, next) {
  try {
    await deleteWebhookEndpoint({
      organizationId: req.auth.organizationId,
      endpointId: req.params.endpointId,
    });
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
}

export async function listWebhookDeliveriesController(req, res, next) {
  try {
    const deliveries = await listWebhookDeliveries(req.auth.organizationId);
    res.status(200).json({ success: true, data: deliveries });
  } catch (err) {
    next(err);
  }
}

export async function retryWebhookDeliveryController(req, res, next) {
  try {
    const delivery = await retryWebhookDelivery({
      organizationId: req.auth.organizationId,
      deliveryId: req.params.deliveryId,
    });
    res.status(200).json({ success: true, data: delivery });
  } catch (err) {
    next(err);
  }
}
