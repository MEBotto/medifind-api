import { z } from 'zod';
import { CreateUserSchema } from './user.dto';

export const AdminCreateUserSchema = CreateUserSchema.extend({
  password: z.string().min(12).refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password exceeds bcrypt byte limit'),
  roleCode: z.enum(['ADMIN', 'PHARMACIST', 'CUSTOMER']),
  pharmacyId: z.string().uuid().nullable().optional(),
}).strict().superRefine((data, ctx) => {
  if (data.roleCode === 'PHARMACIST' && !data.pharmacyId) {
    ctx.addIssue({ code: 'custom', path: ['pharmacyId'], message: 'A pharmacist must have a pharmacy' });
  }
  if (data.roleCode !== 'PHARMACIST' && data.pharmacyId) {
    ctx.addIssue({ code: 'custom', path: ['pharmacyId'], message: 'Only pharmacists can be assigned a pharmacy' });
  }
});
export type AdminCreateUserDTO = z.infer<typeof AdminCreateUserSchema>;

export const AdminAccessSchema = z.object({
  active: z.boolean().optional(),
  roleCode: z.enum(['ADMIN', 'PHARMACIST', 'CUSTOMER']).optional(),
  pharmacyId: z.string().uuid().nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'Provide at least one access change');
export type AdminAccessDTO = z.infer<typeof AdminAccessSchema>;

export const AdminResetPasswordSchema = z.object({
  password: z.string().min(12).refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password exceeds bcrypt byte limit'),
}).strict();
