import { Router } from 'express';
import { signedDownloadController } from '../controllers/documentController.js';

const router = Router();

router.get('/:token', signedDownloadController);

export default router;
