import type { EntityManager } from 'typeorm';

// Lock masters in a stable order and read current status after any concurrent admin update.
export async function lockCatalogAvailability(manager: EntityManager, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows: { id: string; active: boolean }[] = await manager.query(
    'SELECT id, active FROM "catalog_products" WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE',
    [[...new Set(ids)]],
  );
  return new Set(rows.filter(row => row.active).map(row => row.id));
}
