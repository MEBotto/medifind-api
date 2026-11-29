export interface EstimatedLine {
  price: string | null;
  quantity: number;
}

export function calculateReservationEstimate(lines: readonly EstimatedLine[]) {
  let cents = BigInt(0);
  let hasUnknownPrice = false;
  for (const line of lines) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 999) {
      throw new RangeError('Invalid reservation quantity');
    }
    if (line.price === null) {
      hasUnknownPrice = true;
      continue;
    }
    if (!/^\d{1,10}\.\d{2}$/.test(line.price)) {
      throw new RangeError('Invalid estimated price');
    }
    cents += BigInt(line.price.replace('.', '')) * BigInt(line.quantity);
  }
  const estimatedKnownSubtotal = (cents / BigInt(100)).toString() + '.' +
    (cents % BigInt(100)).toString().padStart(2, '0');
  return {
    estimatedTotal: hasUnknownPrice ? null : estimatedKnownSubtotal,
    estimatedKnownSubtotal,
    hasUnknownPrice,
  };
}
