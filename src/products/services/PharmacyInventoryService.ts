import { recordStockMovement, notifyStockThreshold } from './StockMovementService';
import { QueryFailedError } from 'typeorm';
import { inventorySearchPattern, normalizeCatalogSearchField } from './inventory-search';
import { productImages, presentProduct } from '@/media/services/MediaPresentation';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { AuditLog } from '@/audit/models/AuditLog';
import { Pharmacy } from '@/pharmacies/models/Pharmacy';
import { CatalogProduct } from '../models/CatalogProduct';
import { PharmacyProduct } from '../models/PharmacyProduct';
import { AddInventoryDTO, UpdateInventoryDTO, InventoryPageQuery, InventoryCatalogSearchQuery } from '../dtos/pharmacy-inventory.dto';
import { ProductActor, resolveProductPharmacy } from './ProductsService';

const LOW_STOCK_THRESHOLD = 5;

export class PharmacyInventoryService {
  async findPage(actor: ProductActor, filters: InventoryPageQuery) {
    const pharmacyId = resolveProductPharmacy(actor, filters.pharmacyId);
    return AppDataSource.transaction('REPEATABLE READ', async manager => {
      const owned = manager.getRepository(PharmacyProduct).createQueryBuilder('listing')
        .innerJoinAndSelect('listing.product', 'product')
        .leftJoinAndSelect('product.laboratory', 'laboratory')
        .leftJoinAndSelect('product.category', 'category')
        .where('listing.pharmacyId = :pharmacyId', { pharmacyId });
      const counts = await owned.clone().select('COUNT(*)', 'total')
        .addSelect('COUNT(*) FILTER (WHERE listing.active)', 'active')
        .addSelect('COUNT(*) FILTER (WHERE NOT listing.active)', 'inactive')
        .addSelect('COUNT(*) FILTER (WHERE listing.quantity > 0 AND listing.quantity <= listing.lowStockThreshold)', 'low')
        .addSelect('COUNT(*) FILTER (WHERE listing.quantity = 0)', 'out')
        .addSelect('COUNT(*) FILTER (WHERE listing.price IS NULL)', 'unpriced')
        .getRawOne<{ total: string; active: string; inactive: string; low: string; out: string; unpriced: string }>();
      const summary = {
        total: Number(counts?.total ?? 0), active: Number(counts?.active ?? 0), inactive: Number(counts?.inactive ?? 0),
        low: Number(counts?.low ?? 0), out: Number(counts?.out ?? 0), unpriced: Number(counts?.unpriced ?? 0),
      };
      const matching = owned.clone();
      if (filters.search) {
        const normalize = (field: string) => "translate(lower(COALESCE(" + field + ", '')), 'áéíóúüñ', 'aeiouun')";
        const fields = ['product.name', 'product.barcode', 'product.presentation', 'laboratory.name', 'category.name'];
        matching.andWhere('(' + fields.map(field => 'strpos(' + normalize(field) + ', ' + normalize(':search') + ') > 0').join(' OR ') + ')', { search: filters.search });
      }
      switch (filters.status) {
        case 'active': matching.andWhere('listing.active = true'); break;
        case 'inactive': matching.andWhere('listing.active = false'); break;
        case 'low': matching.andWhere('listing.quantity > 0 AND listing.quantity <= listing.lowStockThreshold'); break;
        case 'out': matching.andWhere('listing.quantity = 0'); break;
        case 'unpriced': matching.andWhere('listing.price IS NULL'); break;
      }
      const total = await matching.getCount();
      const totalPages = Math.ceil(total / filters.limit);
      const page = Math.min(filters.page, Math.max(1, totalPages));
      if (filters.sort === 'name') matching.orderBy('product.name', 'ASC');
      else if (filters.sort === 'stock_asc') matching.orderBy('listing.quantity', 'ASC');
      else if (filters.sort === 'stock_desc') matching.orderBy('listing.quantity', 'DESC');
      else matching.orderBy('listing.updatedAt', 'DESC');
      const listings = total ? await matching.addOrderBy('listing.id', 'ASC')
        .skip((page - 1) * filters.limit).take(filters.limit).getMany() : [];
      const galleries = await productImages(listings.map(listing => listing.product.id), manager);
      return {
        listings: listings.map(listing => ({ ...listing, product: presentProduct(listing.product, galleries) })),
        total, page, limit: filters.limit, totalPages, summary, lowStockThreshold: LOW_STOCK_THRESHOLD,
      };
    });
  }

  async list(actor: ProductActor, requestedPharmacyId?: string): Promise<PharmacyProduct[]> {
    const pharmacyId = resolveProductPharmacy(actor, requestedPharmacyId);
    const listings = await AppDataSource.getRepository(PharmacyProduct).find({
      where: { pharmacy: { id: pharmacyId } },
      relations: { product: { laboratory: true, category: true } },
      order: { updatedAt: 'DESC' },
      take: 500,
    });
    const galleries = await productImages(listings.map(listing => listing.product.id));
    return listings.map(listing => ({ ...listing, product: presentProduct(listing.product, galleries) }));
  }

  async searchAvailableCatalog(actor: ProductActor, filters: InventoryCatalogSearchQuery) {
    const pharmacyId = resolveProductPharmacy(actor, filters.pharmacyId);
    const pattern = inventorySearchPattern(filters.search);
    const normalize = normalizeCatalogSearchField;
    return AppDataSource.transaction('REPEATABLE READ', async manager => {
      // Candidate subqueries allow PostgreSQL to use trigram indexes on individual tables.
      const query = manager.getRepository(CatalogProduct).createQueryBuilder('product')
        .leftJoinAndSelect('product.laboratory', 'laboratory')
        .leftJoinAndSelect('product.category', 'category')
        .where('product.active = true')
        .andWhere(`NOT EXISTS (SELECT 1 FROM "pharmacy_products" owned WHERE owned."pharmacyId" = :pharmacyId AND owned."productId" = product.id)`, { pharmacyId })
        .andWhere(`(${['product.name', 'product.barcode', 'product.presentation'].map(field => normalize(field) + ' LIKE :pattern').join(' OR ')}
          OR product."laboratoryId" IN (SELECT lab.id FROM "laboratories" lab WHERE ${normalize('lab.name')} LIKE :pattern)
          OR product."categoryId" IN (SELECT cat.id FROM "categories" cat WHERE ${normalize('cat.name')} LIKE :pattern))`, { pattern })
        .orderBy('product.name', 'ASC').addOrderBy('product.id', 'ASC')
        .skip((filters.page - 1) * filters.limit).take(filters.limit + 1);
      const products = await query.getMany();
      const hasMore = products.length > filters.limit && filters.page < 100;
      const data = products.slice(0, filters.limit);
      const galleries = await productImages(data.map(product => product.id), manager);
      return {
        data: data.map(product => presentProduct(product, galleries)),
        pagination: { page: filters.page, limit: filters.limit, hasMore },
      };
    });
  }

  async catalog(search?: string): Promise<CatalogProduct[]> {
    const repo = AppDataSource.getRepository(CatalogProduct);
    const query = repo.createQueryBuilder('product')
      .leftJoinAndSelect('product.laboratory', 'laboratory')
      .leftJoinAndSelect('product.category', 'category')
      .where('product.active = true').orderBy('product.name', 'ASC').take(100);
    if (search?.trim()) query.andWhere('product.name ILIKE :search', { search: `%${search.trim().replace(/[\\%_]/g, '\\$&')}%` });
    const products = await query.getMany();
    const galleries = await productImages(products.map(product => product.id));
    return products.map(product => presentProduct(product, galleries));
  }

  async add(data: AddInventoryDTO, actor: ProductActor): Promise<PharmacyProduct> {
    const pharmacyId = resolveProductPharmacy(actor, data.pharmacyId);
    return AppDataSource.transaction(async manager => {
      const pharmacy = await manager.findOneBy(Pharmacy, { id: pharmacyId });
      if (!pharmacy) throw new AppError(404, 'Pharmacy not found');
      const product = await manager.findOne(CatalogProduct, { where: { id: data.productId }, lock: { mode: 'pessimistic_read' } });
      if (!product) throw new AppError(404, 'Catalog product not found');
      if (!product.active) throw new AppError(409, 'Catalog product disabled', undefined, 'CATALOG_PRODUCT_DISABLED');
      const repo = manager.getRepository(PharmacyProduct);
      const exists = await repo.findOne({ where: { pharmacy: { id: pharmacyId }, product: { id: product.id } } });
      if (exists) throw new AppError(409, 'Product already listed in pharmacy');
      let listing: PharmacyProduct;
      try {
        listing = await repo.save(repo.create({
          pharmacy, product, price: data.price ?? null, quantity: data.quantity ?? 0, active: data.active ?? false, lowStockThreshold: data.lowStockThreshold ?? 5,
        }));
      } catch (error) {
        if (error instanceof QueryFailedError && error.driverError?.code === '23505' &&
          error.driverError?.constraint === 'UQ_pharmacy_products_pharmacy_product') {
          throw new AppError(409, 'Product already listed in pharmacy');
        }
        throw error;
      }
      await recordStockMovement(manager,listing,0,{kind:'INITIAL',actorKind:'STAFF',actorId:actor.id});
      await notifyStockThreshold(manager,listing,{quantity:0,active:false,lowStockThreshold:listing.lowStockThreshold});
      await manager.getRepository(AuditLog).save({
        action: 'PHARMACY_INVENTORY_ADDED', entityType: 'PharmacyProduct', entityId: listing.id,
        userId: actor.id, pharmacyId, newValues: { productId: product.id, price: listing.price, quantity: listing.quantity, active: listing.active },
      });
      return listing;
    });
  }

  async update(id: string, data: UpdateInventoryDTO, actor: ProductActor): Promise<PharmacyProduct> {
    return AppDataSource.transaction(async manager => {
      const repo = manager.getRepository(PharmacyProduct);
      const listing = await repo.createQueryBuilder('listing')
        .innerJoinAndSelect('listing.pharmacy', 'pharmacy')
        .innerJoinAndSelect('listing.product', 'product')
        .where('listing.id = :id', { id })
        .setLock('pessimistic_write', undefined, ['listing']).getOne();
      if (!listing) throw new AppError(404, 'Inventory listing not found');
      resolveProductPharmacy(actor, listing.pharmacy.id);
      if (data.expectedQuantity !== undefined && data.expectedQuantity !== listing.quantity) {
        throw new AppError(409, 'Stock changed since the listing was opened', undefined, 'INVENTORY_STOCK_CHANGED');
      }
      const before = { price: listing.price, quantity: listing.quantity, active: listing.active, lowStockThreshold: listing.lowStockThreshold };
      if (data.price !== undefined) listing.price = data.price;
      if (data.quantity !== undefined) listing.quantity = data.quantity;
      if (data.active !== undefined) listing.active = data.active;
      if (data.lowStockThreshold !== undefined) listing.lowStockThreshold = data.lowStockThreshold;
      const saved = await repo.save(listing);
      await recordStockMovement(manager,saved,before.quantity,{kind:'ADJUSTMENT',actorKind:'STAFF',actorId:actor.id});
      await notifyStockThreshold(manager,saved,before);
      await manager.getRepository(AuditLog).save({
        action: 'PHARMACY_INVENTORY_UPDATED', entityType: 'PharmacyProduct', entityId: id,
        userId: actor.id, pharmacyId: listing.pharmacy.id,
        oldValues: before, newValues: { price: saved.price, quantity: saved.quantity, active: saved.active, lowStockThreshold: saved.lowStockThreshold },
      });
      return saved;
    });
  }

  async deactivate(id: string, actor: ProductActor): Promise<PharmacyProduct> {
    return this.update(id, { active: false }, actor);
  }
}
