import { Router } from 'express';
import { getEsignStatusController } from '../controllers/esignController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/status', requireAuth, getEsignStatusController);

export default router;
