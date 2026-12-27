import express, { Router } from 'express';
import {
  razorpayWebhookController,
  stripeWebhookController,
} from '../controllers/billingController.js';

const router = Router();

router.post(
  '/razorpay',
  express.raw({ type: 'application/json', limit: '1mb' }),
  razorpayWebhookController
);

router.post(
  '/stripe',
  express.raw({ type: 'application/json', limit: '1mb' }),
  stripeWebhookController
);

export default router;
