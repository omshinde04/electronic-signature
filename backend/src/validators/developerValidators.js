import { z } from 'zod';
import { ALLOWED_API_SCOPES } from '../services/apiKeyService.js';
import { WEBHOOK_EVENT_TYPES } from '../services/webhookService.js';
import { recipientInputSchema } from './signingValidators.js';
import { SigningMode } from '@prisma/client';

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2, 'API key name is required').max(100),
  scopes: z
    .array(z.enum(ALLOWED_API_SCOPES))
    .min(1, 'Select at least one API key scope')
    .default(['documents:read', 'documents:write']),
  expiresAt: z.string().datetime().optional(),
});

export const keyIdParamsSchema = z.object({
  keyId: z.string().uuid('Valid API key ID is required'),
});

export const createWebhookSchema = z.object({
  url: z.string().trim().url('Valid webhook URL is required').max(500),
  description: z.string().trim().max(300).optional(),
  events: z
    .array(z.enum(WEBHOOK_EVENT_TYPES))
    .min(1, 'Select at least one webhook event'),
});

export const updateWebhookSchema = z.object({
  isActive: z.boolean().optional(),
  events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1).optional(),
});

export const webhookIdParamsSchema = z.object({
  endpointId: z.string().uuid('Valid webhook endpoint ID is required'),
});

export const deliveryIdParamsSchema = z.object({
  deliveryId: z.string().uuid('Valid delivery ID is required'),
});

export const v1CreateDocumentSchema = z.object({
  templateId: z.string().uuid('Valid templateId is required'),
  title: z.string().trim().min(2).max(200),
  message: z.string().trim().max(1000).optional(),
  fieldValues: z.record(z.union([z.string(), z.boolean(), z.number()])).default({}),
  signingMode: z.enum([SigningMode.SEQUENTIAL, SigningMode.PARALLEL]).default(SigningMode.SEQUENTIAL),
  recipients: z.array(recipientInputSchema).max(20).optional(),
  sendImmediately: z.boolean().default(false),
  expiresInHours: z.coerce.number().int().min(1).max(720).optional(),
});
