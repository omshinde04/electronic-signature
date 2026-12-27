import {
  inspectMagicLink,
  verifyMagicLinkAndCreateSession,
  getSignerSessionState,
  requestSignerOtp,
  verifySignerOtp,
  getSignerDocumentPdf,
  getSignerCertificatePdf,
  submitSignerSignature,
  declineSignerDocument,
} from '../services/signingService.js';
import { setSignerSessionCookie } from '../middleware/signerAuth.js';

export async function inspectMagicLinkController(req, res, next) {
  try {
    const summary = await inspectMagicLink(req.params.token);
    res.status(200).json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
}

export async function verifyMagicLinkController(req, res, next) {
  try {
    const { sessionClaims, state } = await verifyMagicLinkAndCreateSession(req.params.token, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    setSignerSessionCookie(res, sessionClaims);
    res.status(200).json({ success: true, data: state });
  } catch (err) {
    next(err);
  }
}

export async function getSignerSessionController(req, res, next) {
  try {
    const state = await getSignerSessionState(req.signerSession);
    res.status(200).json({ success: true, data: state });
  } catch (err) {
    next(err);
  }
}

export async function requestSignerOtpController(req, res, next) {
  try {
    const result = await requestSignerOtp(req.signerSession);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function verifySignerOtpController(req, res, next) {
  try {
    const { sessionClaims, state } = await verifySignerOtp(req.signerSession, req.body.code, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    setSignerSessionCookie(res, sessionClaims);
    res.status(200).json({ success: true, data: state });
  } catch (err) {
    next(err);
  }
}

export async function streamSignerPdfController(req, res, next) {
  try {
    const { docFile, buffer } = await getSignerDocumentPdf(req.signerSession);
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${docFile.fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function submitSignatureController(req, res, next) {
  try {
    const result = await submitSignerSignature({
      signerSession: req.signerSession,
      method: req.body.method,
      dataUrl: req.body.dataUrl,
      typedText: req.body.typedText,
      fontFamily: req.body.fontFamily,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function streamSignerCertificateController(req, res, next) {
  try {
    const { docFile, buffer } = await getSignerCertificatePdf(req.signerSession);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${docFile.fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function declineDocumentController(req, res, next) {
  try {
    const state = await declineSignerDocument({
      signerSession: req.signerSession,
      reason: req.body.reason,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(200).json({ success: true, data: state });
  } catch (err) {
    next(err);
  }
}
