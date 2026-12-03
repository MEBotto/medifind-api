import { OrderState } from '../models/Order';
import { canCustomerCancel, canPharmacyTransition, canPharmacyCancel } from './order-transitions';

describe('reservation state transitions', () => {
  const states = Object.values(OrderState);
  const allowed = new Set([
    'pending:preparing',
    'preparing:preparing',
    'preparing:ready',
    'ready:ready',
    'ready:delivered',
    'delivered:delivered',
  ]);
  const pairs = states.flatMap(current => states.map(target => [current, target] as const));

  it.each(pairs)('pharmacy transition %s -> %s', (current, target) => {
    expect(canPharmacyTransition(current, target)).toBe(allowed.has(current + ':' + target));
  });

  it.each(states)('pharmacy cancellation from %s', current => {
    expect(canPharmacyCancel(current)).toBe(['pending', 'preparing', 'ready'].includes(current));
  });

  it.each(states)('customer cancellation from %s', current => {
    expect(canCustomerCancel(current)).toBe(current === OrderState.PENDING);
  });
});
