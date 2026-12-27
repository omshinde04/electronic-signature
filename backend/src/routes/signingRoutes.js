import { Router } from 'express';
import {
  inspectMagicLinkController,
  verifyMagicLinkController,
  getSignerSessionController,
  requestSignerOtpController,
  verifySignerOtpController,
  streamSignerPdfController,
  streamSignerCertificateController,
  submitSignatureController,
  declineDocumentController,
} from '../controllers/signingController.js';
import { initiateSignerEsignController } from '../controllers/esignController.js';
import { requireSignerSession } from '../middleware/signerAuth.js';
import { validate } from '../middleware/validate.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  magicTokenParamsSchema,
  verifyOtpSchema,
  submitSignatureSchema,
  declineDocumentSchema,
} from '../validators/signingValidators.js';

const router = Router();

const linkRateLimiter = createRateLimiter({
  prefix: 'signing-link',
  windowMs: 10 * 60 * 1000,
  max: 40,
});

const otpRateLimiter = createRateLimiter({
  prefix: 'signing-otp',
  windowMs: 10 * 60 * 1000,
  max: 15,
});

// Public magic-link inspection & explicit verification (cookie issued on POST)
router.get(
  '/links/:token',
  linkRateLimiter,
  validate({ params: magicTokenParamsSchema }),
  inspectMagicLinkController
);

router.post(
  '/links/:token/verify',
  linkRateLimiter,
  validate({ params: magicTokenParamsSchema }),
  verifyMagicLinkController
);

// Protected signer-session endpoints
router.use('/session', requireSignerSession);

router.get('/session', getSignerSessionController);
router.post('/session/otp/request', otpRateLimiter, requestSignerOtpController);
router.post(
  '/session/otp/verify',
  otpRateLimiter,
  validate({ body: verifyOtpSchema }),
  verifySignerOtpController
);
router.get('/session/pdf', streamSignerPdfController);
router.get('/session/certificate', streamSignerCertificateController);
router.post(
  '/session/sign',
  validate({ body: submitSignatureSchema }),
  submitSignatureController
);
router.post('/session/esign/initiate', initiateSignerEsignController);
router.post(
  '/session/decline',
  validate({ body: declineDocumentSchema }),
  declineDocumentController
);

export default router;
