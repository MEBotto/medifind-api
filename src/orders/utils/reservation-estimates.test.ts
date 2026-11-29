import { calculateReservationEstimate } from './reservation-estimates';

describe('calculateReservationEstimate', () => {
  it('calculates decimal prices without floating point rounding', () => {
    expect(calculateReservationEstimate([{ price: '0.10', quantity: 3 }, { price: '0.20', quantity: 1 }]))
      .toEqual({ estimatedTotal: '0.50', estimatedKnownSubtotal: '0.50', hasUnknownPrice: false });
  });
  it('keeps the known subtotal when a price is missing', () => {
    expect(calculateReservationEstimate([{ price: '1500.25', quantity: 2 }, { price: null, quantity: 1 }]))
      .toEqual({ estimatedTotal: null, estimatedKnownSubtotal: '3000.50', hasUnknownPrice: true });
  });
  it('distinguishes unknown prices from zero prices', () => {
    expect(calculateReservationEstimate([{ price: null, quantity: 1 }]))
      .toEqual({ estimatedTotal: null, estimatedKnownSubtotal: '0.00', hasUnknownPrice: true });
    expect(calculateReservationEstimate([{ price: '0.00', quantity: 1 }]))
      .toEqual({ estimatedTotal: '0.00', estimatedKnownSubtotal: '0.00', hasUnknownPrice: false });
  });
  it('handles maximum supported price and quantity exactly', () => {
    expect(calculateReservationEstimate([{ price: '9999999999.99', quantity: 999 }]).estimatedTotal)
      .toBe('9989999999990.01');
  });
  it.each(['-1.00', '1.001', 'NaN', '10000000000.00'])('rejects invalid price %s', price => {
    expect(() => calculateReservationEstimate([{ price, quantity: 1 }])).toThrow(RangeError);
  });
  it.each([0, -1, 1.5, 1000])('rejects invalid quantity %p', quantity => {
    expect(() => calculateReservationEstimate([{ price: '1.00', quantity }])).toThrow(RangeError);
  });
});
