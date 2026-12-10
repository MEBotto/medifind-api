import { AdminProductStatusSchema, AdminProductPageSchema } from './dtos/admin-catalog.dto';
import { lockCatalogAvailability } from './services/catalog-availability';
import type { EntityManager } from 'typeorm';

describe('global catalog status', () => {
  it('requires a meaningful reason to deactivate and accepts reactivation', () => {
    expect(AdminProductStatusSchema.safeParse({ active: false }).success).toBe(false);
    expect(AdminProductStatusSchema.safeParse({ active: false, reason: '  ' }).success).toBe(false);
    expect(AdminProductStatusSchema.safeParse({ active: false, reason: 'Retirado del catálogo' }).success).toBe(true);
    expect(AdminProductStatusSchema.safeParse({ active: true }).success).toBe(true);
    expect(AdminProductStatusSchema.safeParse({ active: 'false', reason: 'Retirado' }).success).toBe(false);
    expect(AdminProductPageSchema.safeParse({ active: 'false' }).success).toBe(true);
  });
  it('locks masters and returns only active IDs, deduplicating inputs', async () => {
    const query = jest.fn().mockResolvedValue([{ id: 'a', active: true }, { id: 'b', active: false }]);
    const manager = { query } as unknown as EntityManager;
    expect(await lockCatalogAvailability(manager, ['b', 'a', 'a'])).toEqual(new Set(['a']));
    expect(query).toHaveBeenCalledWith(expect.stringContaining('ORDER BY id FOR SHARE'), [['b', 'a']]);
    query.mockClear();
    expect(await lockCatalogAvailability(manager, [])).toEqual(new Set());
    expect(query).not.toHaveBeenCalled();
  });
});
