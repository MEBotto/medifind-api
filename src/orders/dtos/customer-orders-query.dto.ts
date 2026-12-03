import { z } from 'zod';
import { OrderState } from '../models/Order';

export const CustomerOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(6),
  search: z.string().trim().max(120).default(''),
  state: z.nativeEnum(OrderState).optional(),
  sort: z.enum(['newest', 'oldest']).default('newest'),
});

export type CustomerOrdersQuery = z.infer<typeof CustomerOrdersQuerySchema>;
