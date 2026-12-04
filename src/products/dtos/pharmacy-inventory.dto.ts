import { z } from 'zod';

const price = z.string().regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/, 'Invalid decimal price');
export const AddInventorySchema = z.object({
  productId: z.string().uuid(),
  pharmacyId: z.string().uuid().optional(),
  price: price.nullable().optional(),
  quantity: z.number().int().min(0).max(2147483647).optional(),
  active: z.boolean().optional(),
}).strict();
export const UpdateInventorySchema = AddInventorySchema.omit({ productId: true }).extend({
  pharmacyId: z.never().optional(),
  expectedQuantity: z.number().int().min(0).max(2147483647).optional(),
}).refine(value => value.expectedQuantity === undefined || value.quantity !== undefined, { message: 'Expected quantity requires a quantity update' });
export type AddInventoryDTO = z.infer<typeof AddInventorySchema>;
export type UpdateInventoryDTO = z.infer<typeof UpdateInventorySchema>;

const positiveInteger = (max: number) => z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().min(1).max(max));
export const InventoryPageSchema = z.object({
  pharmacyId: z.string().uuid().optional(),
  page: positiveInteger(1000000).optional().transform(value => value ?? 1),
  limit: positiveInteger(100).optional().transform(value => value ?? 6),
  search: z.string().trim().max(120).optional().transform(value => value ?? ''),
  status: z.enum(['all', 'active', 'inactive', 'low', 'out', 'unpriced']).default('all'),
  sort: z.enum(['recent', 'name', 'stock_asc', 'stock_desc']).default('recent'),
}).strict();
export type InventoryPageQuery = z.infer<typeof InventoryPageSchema>;

export const InventoryCatalogSearchSchema = z.object({
  pharmacyId: z.string().uuid().optional(),
  search: z.string().trim().min(2).max(120).regex(/[\p{L}\p{N}]{2}/u, 'Enter at least two consecutive letters or digits'),
  page: positiveInteger(100).optional().transform(value => value ?? 1),
  limit: positiveInteger(20).optional().transform(value => value ?? 20),
}).strict();
export type InventoryCatalogSearchQuery = z.infer<typeof InventoryCatalogSearchSchema>;
