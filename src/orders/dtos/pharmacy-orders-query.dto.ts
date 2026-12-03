import { z } from 'zod';
import { CustomerOrdersQuerySchema } from './customer-orders-query.dto';

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  if (value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');

export const PharmacyOrdersQuerySchema = CustomerOrdersQuerySchema.extend({
  dateFrom: calendarDate.optional(),
  dateTo: calendarDate.optional(),
}).refine(value => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo, {
  path: ['dateTo'], message: 'End date must not precede start date',
});

export type PharmacyOrdersQuery = z.infer<typeof PharmacyOrdersQuerySchema>;
