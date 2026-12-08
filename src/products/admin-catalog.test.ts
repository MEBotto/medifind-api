import {
  AdminProductCreateSchema, AdminProductUpdateSchema, AdminProductPageSchema,
  AdminReferencePageSchema, AdminReferenceSchema, AdminCatalogIdSchema,
} from './dtos/admin-catalog.dto';

describe('administrative catalog validation', () => {
  it('defaults to ten records and supports server-side pagination', () => {
    expect(AdminProductPageSchema.parse({})).toMatchObject({ page: 1, limit: 10, order: 'ASC' });
    expect(AdminReferencePageSchema.parse({ page: '2', limit: '50', search: '  lab  ' }))
      .toMatchObject({ page: 2, limit: 50, search: 'lab' });
    for (const limit of ['0', '51', '1.5', '-1']) {
      expect(AdminProductPageSchema.safeParse({ limit }).success).toBe(false);
    }
  });

  it('rejects invalid filters and identifiers', () => {
    expect(AdminProductPageSchema.safeParse({ categoryId: 'bad' }).success).toBe(false);
    expect(AdminProductPageSchema.safeParse({ order: 'random' }).success).toBe(false);
    expect(AdminCatalogIdSchema.safeParse('bad').success).toBe(false);
  });

  it('normalizes names and units without changing commercial spelling', () => {
    expect(AdminProductCreateSchema.parse({ name: '  Marca   Plus ', unit: 'miligramos' }))
      .toMatchObject({ name: 'Marca Plus', unit: 'mg' });
    expect(AdminReferenceSchema.parse({ name: '  Lab   A ' })).toEqual({ name: 'Lab A' });
    expect(AdminReferenceSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(AdminProductCreateSchema.safeParse({ name: 'Marca', unit: 'unsupported' }).success).toBe(false);
  });

  it('does not accept pharmacy-specific data in the master catalog', () => {
    for (const field of ['price', 'quantity', 'pharmacyId', 'active']) {
      expect(AdminProductCreateSchema.safeParse({ name: 'Marca', [field]: 1 }).success).toBe(false);
    }
  });

  it('requires a nonempty update and supports clearing optional references', () => {
    expect(AdminProductUpdateSchema.safeParse({}).success).toBe(false);
    expect(AdminProductUpdateSchema.parse({ laboratoryId: null, unit: null, description: null }))
      .toEqual({ laboratoryId: null, unit: null, description: null });
    expect(AdminProductCreateSchema.safeParse({ name: 'Marca', dose: -1 }).success).toBe(false);
    expect(AdminProductCreateSchema.safeParse({ name: 'Marca', barcode: '001' }).success).toBe(false);
  });
});
