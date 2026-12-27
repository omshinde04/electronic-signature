import { z } from 'zod';
import { DocumentFileType, DocumentStatus } from '@prisma/client';

export const createTemplateSchema = z.object({
  name: z.string().trim().min(2, 'Template name is required').max(150),
  description: z.string().trim().max(500).optional(),
  category: z.string().trim().max(80).optional(),
});

export const templateIdParamsSchema = z.object({
  templateId: z.string().uuid('Valid template ID is required'),
});

export const uploadDocumentBodySchema = z.object({
  title: z.string().trim().min(2, 'Document title is required').max(200),
  message: z.string().trim().max(1000).optional(),
});

export const createFromTemplateSchema = z.object({
  templateId: z.string().uuid('Valid template ID is required'),
  title: z.string().trim().min(2, 'Document title is required').max(200),
  message: z.string().trim().max(1000).optional(),
  fieldValues: z.record(z.union([z.string(), z.boolean(), z.number()])).default({}),
});

export const documentIdParamsSchema = z.object({
  documentId: z.string().uuid('Valid document ID is required'),
});

export const documentFileParamsSchema = z.object({
  documentId: z.string().uuid('Valid document ID is required'),
  fileType: z.enum([
    DocumentFileType.ORIGINAL,
    DocumentFileType.PREPARED,
    DocumentFileType.COMPLETED,
    DocumentFileType.CERTIFICATE,
  ]),
});

export const listDocumentsQuerySchema = z.object({
  status: z
    .enum([
      DocumentStatus.DRAFT,
      DocumentStatus.SENT,
      DocumentStatus.IN_PROGRESS,
      DocumentStatus.PENDING_PROVIDER,
      DocumentStatus.COMPLETED,
      DocumentStatus.DECLINED,
      DocumentStatus.EXPIRED,
    ])
    .optional(),
});
