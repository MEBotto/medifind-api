import { z } from 'zod';

export const CartListingIdSchema = z.string().uuid().transform(id => id.toLowerCase());
export const CartQuantitySchema = z.object({
  quantity: z.number().int().min(1).max(999),
}).strict();
export const MAX_CART_ITEMS = 100;

export const CartMergeSchema = z.object({
  items: z.array(z.object({
    listingId: CartListingIdSchema,
    quantity: z.number().int().min(1).max(999),
  }).strict()).min(1).max(MAX_CART_ITEMS),
}).strict().superRefine(({ items }, ctx) => {
  if (new Set(items.map(item => item.listingId)).size !== items.length) {
    ctx.addIssue({ code: 'custom', message: 'Duplicate listing' });
  }
});
export type CartMergeDTO = z.infer<typeof CartMergeSchema>;
