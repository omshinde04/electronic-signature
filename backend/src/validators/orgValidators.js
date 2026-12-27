import { z } from 'zod';
import { OrgRole } from '@prisma/client';

const roleEnum = z.enum([OrgRole.OWNER, OrgRole.ADMIN, OrgRole.VIEWER, OrgRole.RECIPIENT]);

export const inviteMemberSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().trim().toLowerCase().email('Valid email address is required'),
  role: roleEnum,
  password: z
    .string()
    .min(8, 'Temporary password must be at least 8 characters')
    .max(128)
    .optional(),
});

export const updateMemberRoleSchema = z.object({
  role: roleEnum,
});

export const memberIdParamsSchema = z.object({
  memberId: z.string().uuid('Valid member ID is required'),
});
