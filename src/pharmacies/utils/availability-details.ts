import { Pharmacy } from '../models/Pharmacy';
import { localScheduleParts, isRegularlyOpen, nextRegularClosing, nextRegularOpening } from './availability';

export function availabilityDetails(pharmacy: Pharmacy, now: Date, activeShiftId?: string) {
  const local = localScheduleParts(now);
  const onDuty = Boolean(activeShiftId && pharmacy.shift?.id === activeShiftId);
  const regularlyOpen = isRegularlyOpen(pharmacy, local);
  const openNow = onDuty || regularlyOpen;
  const nextOpeningAt = openNow ? null : nextRegularOpening(pharmacy, now);
  const nextClosingAt = onDuty || !regularlyOpen
    ? null : nextRegularClosing(pharmacy, now);
  return {
    onDuty, openNow, status: onDuty ? 'ON_DUTY' : openNow ? 'OPEN' : 'CLOSED',
    nextOpeningAt, nextClosingAt,
    minutesUntilNextOpening: nextOpeningAt ? Math.max(0, Math.ceil((Date.parse(nextOpeningAt) - now.getTime()) / 60000)) : null,
    minutesUntilNextClosing: nextClosingAt ? Math.max(0, Math.ceil((Date.parse(nextClosingAt) - now.getTime()) / 60000)) : null,
  };
}
