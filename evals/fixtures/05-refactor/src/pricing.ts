export function priceStandard(subtotal: number, discountPct: number): number {
  const clamped = Math.max(0, Math.min(100, discountPct));
  const discounted = subtotal * (1 - clamped / 100);
  return Math.round(discounted * 100) / 100;
}

export function priceVip(subtotal: number, discountPct: number): number {
  const clamped = Math.max(0, Math.min(100, discountPct + 10));
  const discounted = subtotal * (1 - clamped / 100);
  return Math.round(discounted * 100) / 100;
}
