import { randomUUID } from 'node:crypto';
import { CheckoutSchema } from './checkout.dto';

describe('CheckoutSchema', () => {
  const pharmacyId = randomUUID();
  const listingId = randomUUID();
  const valid = [{ pharmacyId, items: [{ listingId, quantity: 2 }] }];

  it('accepts valid checkout and normalizes UUIDs', () => {
    expect(CheckoutSchema.parse([{ pharmacyId: pharmacyId.toUpperCase(),
      items: [{ listingId: listingId.toUpperCase(), quantity: 2 }] }])).toEqual(valid);
  });

  it.each([0, -1, 1.5, 1000, '2', null])('rejects invalid quantity %p', quantity => {
    expect(CheckoutSchema.safeParse([{ pharmacyId, items: [{ listingId, quantity }] }]).success).toBe(false);
  });

  it('rejects client supplied prices and user identifiers', () => {
    expect(CheckoutSchema.safeParse([{ ...valid[0], userId: randomUUID() }]).success).toBe(false);
    expect(CheckoutSchema.safeParse([{ pharmacyId, items: [{ listingId, quantity: 2, price: 1 }] }]).success).toBe(false);
  });

  it('rejects duplicate pharmacies even with different UUID casing', () => {
    expect(CheckoutSchema.safeParse([...valid, { pharmacyId: pharmacyId.toUpperCase(),
      items: [{ listingId: randomUUID(), quantity: 1 }] }]).success).toBe(false);
  });

  it('rejects duplicate listings across pharmacies', () => {
    expect(CheckoutSchema.safeParse([...valid, { pharmacyId: randomUUID(),
      items: [{ listingId: listingId.toUpperCase(), quantity: 1 }] }]).success).toBe(false);
  });

  it('rejects empty groups, empty checkout and invalid UUIDs', () => {
    for (const input of [[], [{ pharmacyId, items: [] }],
      [{ pharmacyId: 'invalid', items: valid[0].items }]]) {
      expect(CheckoutSchema.safeParse(input).success).toBe(false);
    }
  });

  it('enforces a global limit of 100 listings', () => {
    const items = Array.from({ length: 100 }, () => ({ listingId: randomUUID(), quantity: 1 }));
    expect(CheckoutSchema.safeParse([{ pharmacyId, items }]).success).toBe(true);
    expect(CheckoutSchema.safeParse([{ pharmacyId, items }, ...valid.map(group => ({
      ...group, pharmacyId: randomUUID(),
    }))]).success).toBe(false);
  });
});
