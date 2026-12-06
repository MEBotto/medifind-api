import { z } from 'zod';
const digits = z.string().trim().regex(/^[1-9]\d{0,14}$/, 'Use 1 to 15 digits without leading zero');
const website = z.string().trim().max(500).url().refine(value => {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}, 'Use an HTTP or HTTPS website without credentials');
export const PharmacyCommercialSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().min(1).max(2000).nullable().optional(),
  phone: digits.nullable().optional(),
  commercialEmail: z.string().trim().max(254).email().nullable().optional(),
  whatsapp: z.string().trim().regex(/^[1-9]\d{6,14}$/, 'Use international digits without + or spaces').nullable().optional(),
  website: website.nullable().optional(),
}).strict().refine(data => Object.keys(data).length > 0, 'At least one field is required');
export type PharmacyCommercialDTO = z.infer<typeof PharmacyCommercialSchema>;
