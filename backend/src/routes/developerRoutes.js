import { Router } from 'express';
import { OrgRole } from '@prisma/client';
import {
  listApiKeysController,
  createApiKeyController,
  revokeApiKeyController,
  listWebhooksController,
  createWebhookController,
  updateWebhookController,
  deleteWebhookController,
  listWebhookDeliveriesController,
  retryWebhookDeliveryController,
} from '../controllers/developerController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createApiKeySchema,
  keyIdParamsSchema,
  createWebhookSchema,
  updateWebhookSchema,
  webhookIdParamsSchema,
  deliveryIdParamsSchema,
} from '../validators/developerValidators.js';

const router = Router();

router.use(requireAuth, requireRole(OrgRole.OWNER, OrgRole.ADMIN));

router.get('/keys', listApiKeysController);
router.post('/keys', validate({ body: createApiKeySchema }), createApiKeyController);
router.delete('/keys/:keyId', validate({ params: keyIdParamsSchema }), revokeApiKeyController);

router.get('/webhooks', listWebhooksController);
router.post('/webhooks', validate({ body: createWebhookSchema }), createWebhookController);
router.patch(
  '/webhooks/:endpointId',
  validate({ params: webhookIdParamsSchema, body: updateWebhookSchema }),
  updateWebhookController
);
router.delete(
  '/webhooks/:endpointId',
  validate({ params: webhookIdParamsSchema }),
  deleteWebhookController
);

router.get('/webhooks/deliveries', listWebhookDeliveriesController);
router.post(
  '/webhooks/deliveries/:deliveryId/retry',
  validate({ params: deliveryIdParamsSchema }),
  retryWebhookDeliveryController
);

export default router;
