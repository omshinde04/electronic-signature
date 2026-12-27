import {
  configureDocumentWorkflow,
  sendDocumentForSigning,
  remindRecipient,
} from '../services/workflowService.js';

export async function configureWorkflowController(req, res, next) {
  try {
    const doc = await configureDocumentWorkflow({
      organizationId: req.auth.organizationId,
      documentId: req.params.documentId,
      ...req.body,
    });
    res.status(200).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

export async function sendDocumentController(req, res, next) {
  try {
    const doc = await sendDocumentForSigning({
      organizationId: req.auth.organizationId,
      documentId: req.params.documentId,
      expiresInHours: req.body?.expiresInHours,
      actorUserId: req.auth.user.id,
      actorLabel: req.auth.user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(200).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

export async function remindRecipientController(req, res, next) {
  try {
    const recipient = await remindRecipient({
      organizationId: req.auth.organizationId,
      documentId: req.params.documentId,
      recipientId: req.params.recipientId,
      actorUserId: req.auth.user.id,
      actorLabel: req.auth.user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(200).json({ success: true, data: recipient });
  } catch (err) {
    next(err);
  }
}
