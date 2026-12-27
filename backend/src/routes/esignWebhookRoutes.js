import express, { Router } from 'express';
import { esignCallbackController } from '../controllers/esignController.js';

const router = Router();

router.post(
  '/callback',
  express.raw({ type: ['application/json', 'application/xml', 'text/xml'], limit: '2mb' }),
  esignCallbackController
);

export default router;
