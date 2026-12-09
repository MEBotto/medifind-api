import { z } from 'zod';
import { CatalogRequestStatus, CatalogRequestType } from '../models/CatalogRequest';

const product = z.object({
  name: z.string().trim().min(2).max(255),
  description: z.string().trim().max(2000).optional(),
  barcode: z.string().trim().min(4).max(100).optional(),
  presentation: z.string().trim().max(100).optional(),
  dose: z.number().int().min(0).max(2147483647).optional(),
  unit: z.string().trim().max(20).optional(),
  laboratoryId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  parentRequestId: z.string().uuid().optional(),
}).strict();

const named = z.object({ name: z.string().trim().min(2).max(255) }).strict();

export const proposalImageIds = z.array(z.string().uuid()).max(5).refine(ids => new Set(ids.map(id => id.toLowerCase())).size === ids.length, 'Duplicate images');
export const CreateCatalogRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(CatalogRequestType.PRODUCT), payload: product, imageIds: proposalImageIds.optional() }).strict(),
  z.object({ type: z.literal(CatalogRequestType.PRODUCT_IMAGES), payload: z.object({ productId: z.string().uuid(), name: z.string().trim().min(2).max(255) }).strict(), imageIds: proposalImageIds.refine(ids => ids.length > 0, 'At least one image is required') }).strict(),
  z.object({ type: z.literal(CatalogRequestType.LABORATORY), payload: named }).strict(),
  z.object({ type: z.literal(CatalogRequestType.CATEGORY), payload: named }).strict(),
]);

export const ReviewCatalogRequestSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE'), payload: z.union([product, named]).optional(), imageSelection: z.object({ originalIds: proposalImageIds, imageIds: proposalImageIds }).strict().optional(), notes: z.string().trim().max(2000).optional() }).strict(),
  z.object({ decision: z.literal('LINK'), entityId: z.string().uuid(), notes: z.string().trim().max(2000).optional() }).strict(),
  z.object({ decision: z.literal('REJECT'), reason: z.string().trim().min(3).max(2000), notes: z.string().trim().max(2000).optional() }).strict(),
]);

export type CreateCatalogRequestDTO = z.infer<typeof CreateCatalogRequestSchema>;
export type ReviewCatalogRequestDTO = z.infer<typeof ReviewCatalogRequestSchema>;

const positive = (max: number) => z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().min(1).max(max));

export const CatalogRequestPageSchema = z.object({
  page: positive(1000000).optional().transform(v => v ?? 1),
  limit: positive(50).optional().transform(v => v ?? 6),
  pharmacyId: z.string().uuid().optional(),
  status: z.nativeEnum(CatalogRequestStatus).optional(),
  type: z.nativeEnum(CatalogRequestType).optional(),
  search: z.string().trim().max(120).optional(),
  sort: z.enum(['newest', 'oldest']).default('newest'),
}).strict();
export type CatalogRequestPageQuery = z.infer<typeof CatalogRequestPageSchema>;

export const CatalogReferenceSearchSchema = z.object({
  type: z.enum(['LABORATORY', 'CATEGORY']),
  search: z.string().trim().min(2).max(120).regex(/[\p{L}\p{N}]{2}/u),
  page: positive(100).optional().transform(v => v ?? 1),
  limit: positive(20).optional().transform(v => v ?? 20),
}).strict();
export type CatalogReferenceSearchQuery = z.infer<typeof CatalogReferenceSearchSchema>;
