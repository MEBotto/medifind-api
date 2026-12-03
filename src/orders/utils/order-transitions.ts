import { OrderState } from '../models/Order';

const nextState: Partial<Record<OrderState, OrderState>> = {
  [OrderState.PENDING]: OrderState.PREPARING,
  [OrderState.PREPARING]: OrderState.READY,
  [OrderState.READY]: OrderState.DELIVERED,
};

export function canPharmacyTransition(current: OrderState, target: OrderState): boolean {
  return nextState[current] === target ||
    (current === target && [OrderState.PREPARING, OrderState.READY, OrderState.DELIVERED].includes(target));
}

export function canCustomerCancel(current: OrderState): boolean {
  return current === OrderState.PENDING;
}

export function canPharmacyCancel(current: OrderState): boolean {
  return [OrderState.PENDING, OrderState.PREPARING, OrderState.READY].includes(current);
}
