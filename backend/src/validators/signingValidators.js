import { z } from 'zod';
import { SigningMode, SignerAuthMethod, SignatureMethod } from '@prisma/client';

const placementSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    x: z.coerce.number().min(0).max(2000),
    y: z.coerce.number().min(0).max(2000),
    width: z.coerce.number().min(40).max(500).default(200),
    height: z.coerce.number().min(20).max(250).default(55),
    fieldName: z.string().max(120).optional(),
  })
  .optional();

export const recipientInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Recipient name is required').max(120),
    email: z.string().trim().toLowerCase().email('Valid recipient email is required'),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[1-9]\d{7,14}$/, 'Valid phone number (e.g. +919876543210) is required')
      .optional()
      .or(z.literal('')),
    roleLabel: z.string().trim().min(1).max(60).default('Signer'),
    signingOrder: z.coerce.number().int().min(1).max(50).default(1),
    authMethod: z
      .enum([
        SignerAuthMethod.MAGIC_LINK,
        SignerAuthMethod.SMS_OTP,
        SignerAuthMethod.MAGIC_LINK_AND_OTP,
        SignerAuthMethod.AADHAAR_ESIGN,
      ])
      .default(SignerAuthMethod.MAGIC_LINK),
    signatureMethod: z
      .enum([SignatureMethod.DRAWN, SignatureMethod.TYPED, SignatureMethod.AADHAAR_ESIGN])
      .default(SignatureMethod.DRAWN),
    placementJson: placementSchema,
  })
  .superRefine((val, ctx) => {
    const needsPhone =
      val.authMethod === SignerAuthMethod.SMS_OTP ||
      val.authMethod === SignerAuthMethod.MAGIC_LINK_AND_OTP;
    if (needsPhone && !val.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'Phone number is required when SMS OTP authentication is selected',
      });
    }
  });

export const configureWorkflowSchema = z.object({
  signingMode: z.enum([SigningMode.SEQUENTIAL, SigningMode.PARALLEL]).default(SigningMode.SEQUENTIAL),
  expiresAt: z.string().datetime({ message: 'Valid ISO datetime is required for expiresAt' }).optional(),
  recipients: z.array(recipientInputSchema).min(1, 'At least one recipient is required').max(20),
});

export const sendDocumentSchema = z.object({
  expiresInHours: z.coerce.number().int().min(1).max(720).optional(),
});

export const recipientActionParamsSchema = z.object({
  documentId: z.string().uuid(),
  recipientId: z.string().uuid(),
});

export const magicTokenParamsSchema = z.object({
  token: z.string().min(32).max(256),
});

export const verifyOtpSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const submitSignatureSchema = z
  .object({
    method: z.enum([SignatureMethod.DRAWN, SignatureMethod.TYPED]),
    dataUrl: z.string().optional(),
    typedText: z.string().trim().max(80).optional(),
    fontFamily: z.enum(['serif', 'cursive', 'sans']).default('cursive'),
    consentAccepted: z.literal(true, {
      errorMap: () => ({ message: 'Electronic signature consent must be accepted' }),
    }),
  })
  .superRefine((val, ctx) => {
    if (val.method === SignatureMethod.DRAWN && !val.dataUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dataUrl'],
        message: 'Drawn signature PNG data URL is required',
      });
    }
    if (val.method === SignatureMethod.TYPED && (!val.typedText || val.typedText.length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['typedText'],
        message: 'Typed signature name (min 2 chars) is required',
      });
    }
  });

export const declineDocumentSchema = z.object({
  reason: z.string().trim().min(2, 'Please provide a decline reason').max(500),
});
