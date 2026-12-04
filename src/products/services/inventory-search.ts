/** SQL expression shared by search and its migration (Spanish accents). */
export const normalizeCatalogSearchField = (field: string) =>
  "translate(lower(COALESCE(" + field + ", '')), 'áéíóúüñ', 'aeiouun')";

export function inventorySearchPattern(search: string): string {
  const normalized = search.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const literal = normalized.replace(/[\\%_]/g, '\\$&');
  return (normalized.length >= 3 ? '%' : '') + literal + '%';
}

/** Process-local bounded limiter; use a shared gateway limiter when scaling replicas. */
export class InventorySearchLimiter {
  private readonly windows = new Map<string, { until: number; count: number }>();
  constructor(private readonly maximum = 60, private readonly windowMs = 60000, private readonly capacity = 10000) {}

  consume(userId: string, now = Date.now()): number {
    let entry = this.windows.get(userId);
    if (!entry || entry.until <= now) {
      if (this.windows.size >= this.capacity) {
        for (const [id, value] of this.windows) if (value.until <= now) this.windows.delete(id);
        if (this.windows.size >= this.capacity) return Math.ceil(this.windowMs / 1000);
      }
      entry = { until: now + this.windowMs, count: 0 };
      this.windows.set(userId, entry);
    }
    if (entry.count >= this.maximum) return Math.max(1, Math.ceil((entry.until - now) / 1000));
    entry.count++;
    return 0;
  }
}
