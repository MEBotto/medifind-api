import { z } from 'zod';

export const UpdateMyCoverageSchema = z.object({
  insurancePlanId: z.string().uuid(),
  membershipNumber: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9][a-zA-Z0-9 .\/-]*$/).nullable(),
}).strict();

export type UpdateMyCoverageDTO = z.infer<typeof UpdateMyCoverageSchema>;
