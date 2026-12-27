import { getEsignProviderStatus } from '../adapters/esignAdapter.js';
import {
  initiateAadhaarEsignForSigner,
  processEsignProviderCallback,
} from '../services/esignService.js';

export async function getEsignStatusController(_req, res) {
  res.status(200).json({
    success: true,
    data: getEsignProviderStatus(),
  });
}

export async function initiateSignerEsignController(req, res, next) {
  try {
    const result = await initiateAadhaarEsignForSigner({
      signerSession: req.signerSession,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function esignCallbackController(req, res, next) {
  try {
    const result = await processEsignProviderCallback({
      rawBodyBuffer: req.body,
      headers: req.headers,
    });
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
