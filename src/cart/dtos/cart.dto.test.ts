import { CartListingIdSchema, CartQuantitySchema } from './cart.dto';

describe('cart validation', () => {
  it('accepts absolute quantities within checkout limits', () => {
    expect(CartQuantitySchema.parse({ quantity: 1 })).toEqual({ quantity: 1 });
    expect(CartQuantitySchema.safeParse({ quantity: 999 }).success).toBe(true);
  });
  it('rejects invalid quantities and client-controlled prices or owners', () => {
    for (const body of [{ quantity: 0 }, { quantity: 1000 }, { quantity: 1.5 }, { quantity: '2' }, { quantity: 1, price: 0 }, { quantity: 1, userId: 'other' }]) {
      expect(CartQuantitySchema.safeParse(body).success).toBe(false);
    }
  });
  it('validates listing IDs', () => {
    expect(CartListingIdSchema.safeParse('invalid').success).toBe(false);
    expect(CartListingIdSchema.parse('123E4567-E89B-42D3-A456-426614174000')).toBe('123e4567-e89b-42d3-a456-426614174000');
  });
});
