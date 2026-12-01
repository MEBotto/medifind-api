import { z } from 'zod';

export const CartListingIdSchema = z.string().uuid().transform(id => id.toLowerCase());
export const CartQuantitySchema = z.object({
  quantity: z.number().int().min(1).max(999),
}).strict();
export const MAX_CART_ITEMS = 100;
