import { z } from 'zod';
import { canonicalCatalogUnit, cleanCatalogText } from '../services/catalog-normalization';

const positive = (max: number, fallback: number) => z.string().regex(/^[1-9]\d*$/)
  .transform(Number).pipe(z.number().int().min(1).max(max)).optional().transform(v => v ?? fallback);

const pageFields = {
  page: positive(1000000, 1),
  limit: positive(50, 10),
  search: z.string().trim().max(120).optional(),
  order: z.enum(['ASC', 'DESC']).default('ASC'),
};

export const AdminReferencePageSchema = z.object(pageFields).strict();
export const AdminProductPageSchema = z.object({
  ...pageFields,
  categoryId: z.string().uuid().optional(),
  laboratoryId: z.string().uuid().optional(),
}).strict();
export const AdminCatalogIdSchema = z.string().uuid();

const name = z.string().transform(cleanCatalogText).pipe(z.string().min(2).max(255));
const unit = z.string().trim().max(20).transform(v => canonicalCatalogUnit(v))
  .refine(v => v !== undefined, 'Unsupported product unit');

export const AdminReferenceSchema = z.object({ name }).strict();
export const AdminProductCreateSchema = z.object({
  name,
  description: z.string().trim().max(2000).nullable().optional(),
  barcode: z.string().trim().min(4).max(100).nullable().optional(),
  presentation: z.string().transform(cleanCatalogText).pipe(z.string().max(100)).nullable().optional(),
  dose: z.number().int().min(0).max(2147483647).nullable().optional(),
  unit: unit.nullable().optional(),
  laboratoryId: z.string().uuid().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
}).strict();
export const AdminProductUpdateSchema = AdminProductCreateSchema.partial()
  .refine(value => Object.keys(value).length > 0, 'At least one field is required');

export type AdminReferencePage = z.infer<typeof AdminReferencePageSchema>;
export type AdminProductPage = z.infer<typeof AdminProductPageSchema>;
export type AdminProductInput = z.infer<typeof AdminProductUpdateSchema>;
