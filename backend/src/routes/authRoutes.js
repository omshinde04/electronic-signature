import { Router } from 'express';
import {
  registerController,
  loginController,
  refreshController,
  logoutController,
  meController,
  switchOrgController,
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { registerSchema, loginSchema, switchOrgSchema } from '../validators/authValidators.js';

const router = Router();

const authRateLimiter = createRateLimiter({
  prefix: 'auth',
  windowMs: 15 * 60 * 1000,
  max: 20,
});

router.post('/register', authRateLimiter, validate({ body: registerSchema }), registerController);
router.post('/login', authRateLimiter, validate({ body: loginSchema }), loginController);
router.post('/refresh', refreshController);
router.post('/logout', logoutController);
router.get('/me', requireAuth, meController);
router.post('/switch-org', requireAuth, validate({ body: switchOrgSchema }), switchOrgController);

export default router;
