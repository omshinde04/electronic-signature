import crypto from 'node:crypto';
import { TemplateStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { storageAdapter } from '../adapters/storageAdapter.js';
import { validateAndParsePdf, extractAcroFormSchema } from './pdfService.js';
import { AppError } from '../utils/appError.js';

/**
 * Lists active pre-built system templates and templates owned by the organization.
 */
export async function listTemplates(organizationId) {
  return prisma.template.findMany({
    where: {
      status: TemplateStatus.ACTIVE,
      OR: [{ isSystem: true }, { organizationId }],
    },
    select: {
      id: true,
      organizationId: true,
      isSystem: true,
      name: true,
      description: true,
      category: true,
      sha256Hash: true,
      fieldSchemaJson: true,
      status: true,
      createdAt: true,
    },
    orderBy: [{ isSystem: 'desc' }, { createdAt: 'desc' }],
  });
}

/**
 * Retrieves a single template if it is a system template or belongs to the tenant org.
 */
export async function getTemplateById({ templateId, organizationId }) {
  const template = await prisma.template.findFirst({
    where: {
      id: templateId,
      status: TemplateStatus.ACTIVE,
      OR: [{ isSystem: true }, { organizationId }],
    },
  });

  if (!template) {
    throw new AppError(404, 'Template not found', 'TEMPLATE_NOT_FOUND');
  }
  return template;
}

/**
 * Validates and saves a custom organization AcroForm PDF template into private storage.
 */
export async function createOrganizationTemplate({
  organizationId,
  userId,
  name,
  description,
  category,
  file,
}) {
  if (!file?.buffer) {
    throw new AppError(400, 'Template PDF file is required', 'FILE_REQUIRED');
  }

  const pdfDoc = await validateAndParsePdf(file.buffer);
  const fieldSchemaJson = extractAcroFormSchema(pdfDoc);
  const storageKey = `templates/org/${organizationId}/${crypto.randomUUID()}.pdf`;

  const stored = await storageAdapter.putObject({
    key: storageKey,
    buffer: file.buffer,
    contentType: 'application/pdf',
  });

  return prisma.template.create({
    data: {
      organizationId,
      isSystem: false,
      name,
      description: description || null,
      category: category || 'Custom',
      storageKey: stored.storageKey,
      sha256Hash: stored.sha256Hash,
      fieldSchemaJson,
      status: TemplateStatus.ACTIVE,
      createdById: userId,
    },
  });
}

/**
 * Loads the raw PDF bytes for an authorized template preview.
 */
export async function getTemplatePdfBuffer({ templateId, organizationId }) {
  const template = await getTemplateById({ templateId, organizationId });
  const buffer = await storageAdapter.getObjectBuffer(template.storageKey);
  return { template, buffer };
}
