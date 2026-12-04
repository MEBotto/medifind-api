import { AddInventorySchema, UpdateInventorySchema, InventoryPageSchema, InventoryCatalogSearchSchema, StockChangeSchema, StockMovementPageSchema } from '../dtos/pharmacy-inventory.dto';
import { resolveProductPharmacy } from './ProductsService';

import { InventorySearchLimiter, inventorySearchPattern } from './inventory-search';

describe('Available catalog search', () => {
  it('requires a bounded search and a maximum of twenty results', () => {
    expect(InventoryCatalogSearchSchema.parse({ search: ' ácido ' })).toEqual({ search: 'ácido', page: 1, limit: 20 });
    for (const input of [{}, { search: 'a' }, { search: '%%' }, { search: ['aa'] }, { search: 'ab', limit: '21' }, { search: 'ab', page: '101' }]) {
      expect(InventoryCatalogSearchSchema.safeParse(input).success).toBe(false);
    }
    expect(inventorySearchPattern('ÁC')).toBe('ac%');
    expect(inventorySearchPattern('Áci%_')).toBe('%aci\\%\\_%');
  });

  it('limits each account independently and renews expired windows', () => {
    const limiter = new InventorySearchLimiter(2, 1000, 2);
    expect(limiter.consume('a', 0)).toBe(0);
    expect(limiter.consume('a', 10)).toBe(0);
    expect(limiter.consume('a', 20)).toBe(1);
    expect(limiter.consume('b', 20)).toBe(0);
    expect(limiter.consume('c', 20)).toBe(1);
    expect(limiter.consume('c', 1100)).toBe(0);
  });
});

describe('Pharmacy inventory validation and isolation', () => {
  const pharmacist = { id: 'user', role: 'PHARMACIST', pharmacyId: 'my-pharmacy' };

  it('validates pagination, filter values and stock compare-and-set inputs', () => {
    expect(InventoryPageSchema.parse({})).toMatchObject({ page: 1, limit: 6, status: 'all', sort: 'recent' });
    for (const query of [{ page: '0' }, { limit: '101' }, { page: ['1'] }, { status: 'invalid' }, { search: 'x'.repeat(121) }]) {
      expect(InventoryPageSchema.safeParse(query).success).toBe(false);
    }
    expect(UpdateInventorySchema.safeParse({ quantity: 4, expectedQuantity: 5 }).success).toBe(true);
    expect(UpdateInventorySchema.safeParse({ expectedQuantity: 5 }).success).toBe(false);
    expect(UpdateInventorySchema.safeParse({ quantity: 2147483648 }).success).toBe(false);
  });

  it('allows pharmacist to manage only their pharmacy', () => {
    expect(resolveProductPharmacy(pharmacist)).toBe('my-pharmacy');
    expect(() => resolveProductPharmacy(pharmacist, 'other-pharmacy'))
      .toThrow('Cannot manage another pharmacy');
  });

  it('requires pharmacyId for admin operations', () => {
    expect(() => resolveProductPharmacy({ id: 'admin', role: 'ADMIN', pharmacyId: null }))
      .toThrow('A pharmacy is required');
  });

  it('rejects negative stock and invalid prices', () => {
    const productId = '11111111-1111-4111-8111-111111111111';
    expect(AddInventorySchema.safeParse({ productId, quantity: -1 }).success).toBe(false);
    expect(AddInventorySchema.safeParse({ productId, price: '12.345' }).success).toBe(false);
    expect(AddInventorySchema.safeParse({ productId, price: '-1.00' }).success).toBe(false);
  });

  it('accepts exact decimal price strings', () => {
    const productId = '11111111-1111-4111-8111-111111111111';
    expect(AddInventorySchema.safeParse({ productId, price: '120.50', quantity: 5, active: true }).success).toBe(true);
  });

  it('disallows product reassignment or pharmacy changes through update', () => {
    expect(UpdateInventorySchema.safeParse({ productId: '11111111-1111-4111-8111-111111111111' }).success).toBe(false);
    expect(UpdateInventorySchema.safeParse({ pharmacyId: '11111111-1111-4111-8111-111111111111' }).success).toBe(false);
  });
});

describe('Stock operation input',()=>{
  it('rejects incompatible reasons, negative quantities and bad dates',()=>{
    expect(StockChangeSchema.safeParse({operation:'add',quantity:2,expectedQuantity:3,reason:'EXPIRED'}).success).toBe(false);
    expect(StockChangeSchema.safeParse({operation:'remove',quantity:0,expectedQuantity:3,reason:'DAMAGED'}).success).toBe(false);
    expect(StockChangeSchema.safeParse({operation:'adjust',quantity:0,expectedQuantity:3,reason:'ADJUSTMENT'}).success).toBe(true);
    expect(StockChangeSchema.safeParse({operation:'add',quantity:1,expectedQuantity:3,reason:'OTHER'}).success).toBe(false);
    expect(StockMovementPageSchema.safeParse({dateFrom:'2026-02-30'}).success).toBe(false);
    expect(StockMovementPageSchema.safeParse({dateFrom:'2026-12-02',dateTo:'2026-12-01'}).success).toBe(false);
  });
});
