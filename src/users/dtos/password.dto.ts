import { z } from 'zod';

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: z.string().min(12).refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password exceeds bcrypt byte limit'),
}).strict().refine(data => data.currentPassword !== data.newPassword, { path: ['newPassword'], message: 'Choose a different password' });

export type ChangePasswordDTO = z.infer<typeof ChangePasswordSchema>;
