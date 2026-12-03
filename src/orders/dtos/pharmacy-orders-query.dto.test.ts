import { PharmacyOrdersQuerySchema as schema } from './pharmacy-orders-query.dto';

describe('PharmacyOrdersQuerySchema', () => {
  it('preserves existing defaults', () => {
    expect(schema.parse({})).toEqual({ page: 1, limit: 6, search: '', sort: 'newest' });
  });
  it.each([{ dateFrom: '2024-02-29' }, { dateTo: '2026-12-04' }, { dateFrom: '2026-12-04', dateTo: '2026-12-04' }])('accepts %j', query => {
    expect(schema.safeParse(query).success).toBe(true);
  });
  it.each([{ dateFrom: '2026-02-29' }, { dateTo: '2026-04-31' }, { dateFrom: '2026-2-01' }, { dateFrom: '0000-01-01' }, { dateFrom: '2026-12-05', dateTo: '2026-12-04' }, { dateFrom: ['2026-12-04'] }])('rejects %j', query => {
    expect(schema.safeParse(query).success).toBe(false);
  });
});
