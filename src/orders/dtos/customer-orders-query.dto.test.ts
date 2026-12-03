import { CustomerOrdersQuerySchema } from './customer-orders-query.dto';
describe('CustomerOrdersQuerySchema', () => {
  it('defaults to six orders per page', () => {
    expect(CustomerOrdersQuerySchema.parse({})).toEqual({ page: 1, limit: 6, search: '', sort: 'newest' });
  });
  it('accepts valid query strings', () => {
    expect(CustomerOrdersQuerySchema.parse({ page: '2', limit: '3', state: 'ready', search: ' Farmacia ', sort: 'oldest' }))
      .toEqual({ page: 2, limit: 3, state: 'ready', search: 'Farmacia', sort: 'oldest' });
  });
  it.each([{ page: '0' }, { limit: '101' }, { state: 'all' }, { sort: 'price' }, { search: 'x'.repeat(121) }, { search: ['a','b'] }])('rejects %j', input => {
    expect(CustomerOrdersQuerySchema.safeParse(input).success).toBe(false);
  });
});
