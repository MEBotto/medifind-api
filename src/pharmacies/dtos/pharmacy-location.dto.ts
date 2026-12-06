import { z } from 'zod';
export const PharmacyLocationSchema = z.object({
  address: z.string().trim().min(2).max(500),
  lat: z.number().finite().min(-90).max(90).nullable(),
  lng: z.number().finite().min(-180).max(180).nullable(),
}).strict().refine(data => (data.lat === null) === (data.lng === null), {
  message: 'Both coordinates must be provided together', path: ['lng'],
});
export type PharmacyLocationDTO = z.infer<typeof PharmacyLocationSchema>;
