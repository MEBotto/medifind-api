import { z } from 'zod';

const dayMs = 86400000;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const time = Date.parse(value + 'T00:00:00Z');
  return value >= '2000-01-01' && value <= '2100-12-31' && Number.isFinite(time)
    && new Date(time).toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');

export const PharmacyReportSchema = z.object({
  dateFrom: date, dateTo: date, groupBy: z.enum(['day', 'week', 'month']).default('day'),
}).strict().refine(value => {
  const days = (Date.parse(value.dateTo) - Date.parse(value.dateFrom)) / dayMs + 1;
  return days >= 1 && days <= 366;
}, 'Report range must contain 1 to 366 days');

export type PharmacyReportQuery = z.infer<typeof PharmacyReportSchema>;
export function comparisonPeriod(query: PharmacyReportQuery) {
  const start = Date.parse(query.dateFrom);
  const days = (Date.parse(query.dateTo) - start) / dayMs + 1;
  return {
    dateFrom: new Date(start - days * dayMs).toISOString().slice(0, 10),
    dateTo: new Date(start - dayMs).toISOString().slice(0, 10),
  };
}
