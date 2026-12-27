import {
  listTemplates,
  getTemplateById,
  createOrganizationTemplate,
  getTemplatePdfBuffer,
} from '../services/templateService.js';

export async function listTemplatesController(req, res, next) {
  try {
    const templates = await listTemplates(req.auth.organizationId);
    res.status(200).json({ success: true, data: templates });
  } catch (err) {
    next(err);
  }
}

export async function getTemplateController(req, res, next) {
  try {
    const template = await getTemplateById({
      templateId: req.params.templateId,
      organizationId: req.auth.organizationId,
    });
    res.status(200).json({ success: true, data: template });
  } catch (err) {
    next(err);
  }
}

export async function createTemplateController(req, res, next) {
  try {
    const template = await createOrganizationTemplate({
      organizationId: req.auth.organizationId,
      userId: req.auth.user.id,
      ...req.body,
      file: req.file,
    });
    res.status(201).json({ success: true, data: template });
  } catch (err) {
    next(err);
  }
}

export async function streamTemplateFileController(req, res, next) {
  try {
    const { template, buffer } = await getTemplatePdfBuffer({
      templateId: req.params.templateId,
      organizationId: req.auth.organizationId,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${template.name.replace(/[^a-zA-Z0-9._-]+/g, '_')}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}
