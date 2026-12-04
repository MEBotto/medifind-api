import { z } from 'zod';
import { STOCK_MOVEMENT_KINDS } from '../models/StockMovement';

const price = z.string().regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/, 'Invalid decimal price');
export const AddInventorySchema = z.object({
  productId: z.string().uuid(),
  pharmacyId: z.string().uuid().optional(),
  price: price.nullable().optional(),
  quantity: z.number().int().min(0).max(2147483647).optional(),
  active: z.boolean().optional(),
  lowStockThreshold: z.number().int().min(0).max(2147483647).optional(),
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

const quantity = z.number().int().min(0).max(2147483647);
export const StockChangeSchema = z.object({
  operation: z.enum(['add','remove','adjust']),
  quantity,
  expectedQuantity: quantity,
  reason: z.enum(['RESTOCK','ADJUSTMENT','DAMAGED','EXPIRED','OTHER']),
  notes: z.string().trim().max(500).optional(),
}).strict().superRefine((v, ctx) => {
  if (v.operation !== 'adjust' && v.quantity === 0) ctx.addIssue({code:'custom',path:['quantity'],message:'Quantity must be positive'});
  if ((v.reason === 'RESTOCK' && v.operation !== 'add') ||
      (['DAMAGED','EXPIRED'].includes(v.reason) && v.operation !== 'remove')) ctx.addIssue({code:'custom',path:['reason'],message:'Reason does not match operation'});
  if (v.reason === 'OTHER' && !v.notes) ctx.addIssue({code:'custom',path:['notes'],message:'Notes required'});
});
export type StockChangeDTO = z.infer<typeof StockChangeSchema>;
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(v + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === v;
});
export const StockMovementPageSchema = z.object({
  pharmacyId: z.string().uuid().optional(), listingId: z.string().uuid().optional(),
  page: positiveInteger(1000000).optional().transform(v => v ?? 1),
  limit: positiveInteger(100).optional().transform(v => v ?? 6),
  search: z.string().trim().max(120).optional(),
  kind: z.enum(STOCK_MOVEMENT_KINDS).optional(),
  direction: z.enum(['in','out']).optional(),
  dateFrom: calendarDate.optional(), dateTo: calendarDate.optional(),
}).strict().refine(v => !v.dateFrom || !v.dateTo || v.dateFrom <= v.dateTo, {message:'Invalid date range'});
export type StockMovementPageQuery = z.infer<typeof StockMovementPageSchema>;
