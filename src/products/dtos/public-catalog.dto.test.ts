import { PublicCatalogQuerySchema, PublicProductIdSchema, ProductPharmaciesQuerySchema, PublicListingsQuerySchema, PublicCatalogFiltersQuerySchema } from './public-catalog.dto';

describe('public catalog query validation', () => {
  it('requires a search term of at least two characters', () => {
    expect(PublicCatalogQuerySchema.safeParse({ q: 'a' }).success).toBe(false);
    expect(PublicCatalogQuerySchema.safeParse({ q: 'paracetamol' }).success).toBe(true);
  });

  it('applies pagination defaults', () => {
    const result = PublicCatalogQuerySchema.parse({ q: 'ibuprofeno' });
    expect(result).toEqual({ q: 'ibuprofeno', page: 1, limit: 20 });
  });

  it('rejects oversized pages and limits', () => {
    expect(PublicCatalogQuerySchema.safeParse({ q: 'ibuprofeno', limit: '100' }).success).toBe(false);
    expect(PublicCatalogQuerySchema.safeParse({ q: 'ibuprofeno', page: '-1' }).success).toBe(false);
  });

  it('validates product identifiers', () => {
    expect(PublicProductIdSchema.safeParse('not-an-id').success).toBe(false);
    expect(PublicProductIdSchema.safeParse('11111111-1111-4111-8111-111111111111').success).toBe(true);
  });
});

describe('geographic product pharmacy search validation', () => {
  it('allows default filters without coordinates', () => {
    expect(ProductPharmaciesQuerySchema.parse({})).toEqual({
      orderBy: 'price', order: 'ASC', page: 1, limit: 20,
    });
  });
  it('requires coordinates in pairs', () => {
    expect(ProductPharmaciesQuerySchema.safeParse({ lat: '-34.6' }).success).toBe(false);
  });
  it('requires coordinates for distance ordering and radius', () => {
    expect(ProductPharmaciesQuerySchema.safeParse({ orderBy: 'distance' }).success).toBe(false);
    expect(ProductPharmaciesQuerySchema.safeParse({ radiusKm: '5' }).success).toBe(false);
  });
  it('accepts valid geospatial filters', () => {
    expect(ProductPharmaciesQuerySchema.safeParse({
      lat: '-34.6037', lng: '-58.3816', radiusKm: '10', orderBy: 'distance',
    }).success).toBe(true);
  });
  it('rejects invalid bounds and excess limits', () => {
    expect(ProductPharmaciesQuerySchema.safeParse({ lat: '95', lng: '0' }).success).toBe(false);
    expect(ProductPharmaciesQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(ProductPharmaciesQuerySchema.safeParse({ lat: '0', lng: '181' }).success).toBe(false);
  });
});

describe('public listing geography and scoped facets', () => {
  it('keeps coordinates optional', () => {
    expect(PublicListingsQuerySchema.safeParse({}).success).toBe(true);
  });
  it('validates distance filters', () => {
    expect(PublicListingsQuerySchema.safeParse({ lat: '0', lng: '0', radiusKm: '5', orderBy: 'distance' }).success).toBe(true);
    for (const query of [{ lat: '0' }, { radiusKm: '5' }, { orderBy: 'distance' }, { lat: '', lng: '0' }, { lat: '91', lng: '0' }]) {
      expect(PublicListingsQuerySchema.safeParse(query).success).toBe(false);
    }
  });
  it('validates pharmacy facet scope', () => {
    expect(PublicCatalogFiltersQuerySchema.safeParse({ pharmacyId: '11111111-1111-4111-8111-111111111111' }).success).toBe(true);
    expect(PublicCatalogFiltersQuerySchema.safeParse({ pharmacyId: 'invalid' }).success).toBe(false);
  });
});

describe('geographic catalog facets', () => {
  it('preserves global and pharmacy-scoped queries', () => {
    expect(PublicCatalogFiltersQuerySchema.parse({})).toEqual({});
    const pharmacyId = '11111111-1111-4111-8111-111111111111';
    expect(PublicCatalogFiltersQuerySchema.parse({ pharmacyId })).toEqual({ pharmacyId: [pharmacyId] });
    expect(PublicCatalogFiltersQuerySchema.parse({ pharmacyId, lat: '0', lng: '0', radiusKm: '5' }))
      .toEqual({ pharmacyId: [pharmacyId], lat: 0, lng: 0, radiusKm: 5 });
  });
  it('rejects incomplete or invalid geography', () => {
    for (const query of [
      { lat: '0' }, { lng: '0' }, { radiusKm: '5' },
      { lat: '', lng: '0' }, { lat: '91', lng: '0' },
      { lat: '0', lng: '181' }, { lat: '0', lng: '0', radiusKm: '0' },
      { lat: '0', lng: '0', radiusKm: '501' }, { orderBy: 'distance' },
    ]) {
      expect(PublicCatalogFiltersQuerySchema.safeParse(query).success).toBe(false);
    }
  });
});
