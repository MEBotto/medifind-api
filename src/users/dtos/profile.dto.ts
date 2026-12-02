import { z } from 'zod';

const name = z.string().trim().min(2).max(100);
export const UpdateMyProfileSchema = z.object({
  username: z.string().trim().min(3).max(100).optional(),
  firstName: name.optional(),
  lastName: name.optional(),
  dni: z.string().trim().regex(/^[0-9]{7,8}$/).refine(value => Number(value) > 0).nullable().optional(),
  phone: z.string().trim().max(30).regex(/^\+?[0-9 ()-]+$/)
    .refine(value => { const digits = value.replace(/\D/g, '').length; return digits >= 7 && digits <= 15; })
    .nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'At least one profile field is required');

export type UpdateMyProfileDTO = z.infer<typeof UpdateMyProfileSchema>;
