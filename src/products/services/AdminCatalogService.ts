import { EntityManager } from 'typeorm';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { User } from '@/users/models/User';
import { Notification } from '@/notifications/models/Notification';
import { publishNotifications } from '@/notifications/realtime/notification-publisher';
import { AuditLog } from '@/audit/models/AuditLog';
import { productImages, presentProduct } from '@/media/services/MediaPresentation';
import { CatalogProduct } from '../models/CatalogProduct';
import { Category } from '../models/Category';
import { Laboratory } from '../models/Laboratory';
import { AdminProductInput, AdminProductPage, AdminReferencePage, AdminProductStatus } from '../dtos/admin-catalog.dto';
import { catalogIdentity, catalogIdentitySQL, catalogUnitSQL } from './catalog-normalization';
import { inventorySearchPattern, normalizeCatalogSearchField } from './inventory-search';

export type ReferenceKind = 'categories' | 'laboratories';
const referenceEntity = (kind: ReferenceKind) => kind === 'categories' ? Category : Laboratory;
const pagination = (page: number, limit: number, total: number) => ({ page, limit, total, pages: Math.ceil(total / limit) });

function snapshot(product: CatalogProduct) {
  return {
    name: product.name, description: product.description, barcode: product.barcode,
    presentation: product.presentation, dose: product.dose, unit: product.unit,
    laboratoryId: product.laboratory?.id ?? null, categoryId: product.category?.id ?? null,
  };
}

async function audit(manager: EntityManager, actorId: string, entityType: string, entityId: string,
  action: string, oldValues: Record<string, unknown> | null, newValues: Record<string, unknown>) {
  await manager.getRepository(AuditLog).save({ userId: actorId, entityType, entityId, action, oldValues, newValues });
}

async function lockCatalog(manager: EntityManager) {
  // Same transaction lock as approval of pharmacist catalog requests.
  await manager.query('SELECT pg_advisory_xact_lock($1)', [74321001]);
}

export class AdminCatalogService {
  async products(filters: AdminProductPage) {
    return AppDataSource.transaction('REPEATABLE READ', async manager => {
      const qb = manager.getRepository(CatalogProduct).createQueryBuilder('product')
        .leftJoinAndSelect('product.category', 'category').leftJoinAndSelect('product.laboratory', 'laboratory');
      if (filters.search) {
        const fields = ['product.name', 'product.barcode', 'product.presentation', 'laboratory.name'];
        qb.andWhere('(' + fields.map(field => normalizeCatalogSearchField(field) + ' LIKE :term').join(' OR ') + ')',
          { term: inventorySearchPattern(filters.search) });
      }
      if (filters.active !== undefined) qb.andWhere('product.active = :active', { active: filters.active === 'true' });
      if (filters.categoryId) qb.andWhere('category.id = :categoryId', { categoryId: filters.categoryId });
      if (filters.laboratoryId) qb.andWhere('laboratory.id = :laboratoryId', { laboratoryId: filters.laboratoryId });
      const total = await qb.getCount();
      const page = Math.min(filters.page, Math.max(1, Math.ceil(total / filters.limit)));
      const rows = await qb.orderBy('product.name', filters.order).addOrderBy('product.id', 'ASC')
        .skip((page - 1) * filters.limit).take(filters.limit).getMany();
      return { data: await this.present(manager, rows), pagination: pagination(page, filters.limit, total) };
    });
  }

  private async present(manager: EntityManager, rows: CatalogProduct[]) {
    const ids = rows.map(row => row.id);
    const galleries = await productImages(ids, manager);
    const counts: { productId: string; count: string }[] = ids.length ? await manager.query(
      'SELECT "productId", COUNT(*) AS count FROM pharmacy_products WHERE "productId" = ANY($1::uuid[]) GROUP BY "productId"', [ids]) : [];
    const byId = new Map(counts.map(row => [row.productId, Number(row.count)]));
    return rows.map(row => ({ ...presentProduct(row, galleries), pharmacyCount: byId.get(row.id) ?? 0 }));
  }

  private async findProduct(manager: EntityManager, id: string) {
    const product = await manager.getRepository(CatalogProduct).findOne({
      where: { id }, relations: { laboratory: true, category: true },
    });
    if (!product) throw new AppError(404, 'Catalog product not found');
    return product;
  }

  async product(id: string) {
    return AppDataSource.transaction('REPEATABLE READ', async manager =>
      (await this.present(manager, [await this.findProduct(manager, id)]))[0]);
  }

  async changeStatus(id: string, input: AdminProductStatus, actorId: string) {
    return AppDataSource.transaction(async manager => {
      await lockCatalog(manager);
      const repo = manager.getRepository(CatalogProduct);
      const product = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!product) throw new AppError(404, 'Catalog product not found');
      if (product.active === input.active) return (await this.present(manager, [await this.findProduct(manager, id)]))[0];
      const before = { active: product.active, deactivationReason: product.deactivationReason, statusChangedAt: product.statusChangedAt };
      product.active = input.active;
      product.deactivationReason = input.active ? null : input.reason;
      product.statusChangedAt = new Date();
      await repo.save(product);
      await audit(manager, actorId, 'CatalogProduct', id, input.active ? 'CATALOG_PRODUCT_ACTIVATED' : 'CATALOG_PRODUCT_DEACTIVATED', before,
        { active: product.active, deactivationReason: product.deactivationReason, statusChangedAt: product.statusChangedAt, reason: input.reason ?? null });
      const users = await manager.getRepository(User).createQueryBuilder('account')
        .innerJoin('account.role', 'role').innerJoin('account.pharmacy', 'pharmacy')
        .where('account.active = true AND role.code = :role', { role: 'PHARMACIST' })
        .andWhere('EXISTS (SELECT 1 FROM pharmacy_products pp WHERE pp."pharmacyId" = pharmacy.id AND pp."productId" = :id)', { id })
        .select('account.id', 'id').getRawMany<{ id: string }>();
      if (users.length) {
        const notifications = await manager.getRepository(Notification).save(users.map(user => ({
          userId: user.id, type: input.active ? 'CATALOG_PRODUCT_ACTIVATED' : 'CATALOG_PRODUCT_DEACTIVATED',
          title: input.active ? 'Producto rehabilitado' : 'Producto deshabilitado',
          message: product.name + (input.active ? ' · Vuelve a estar habilitado en el catálogo maestro.' : ' · Bloqueado globalmente. Motivo: ' + input.reason),
          catalogRequestId: null, orderId: null, readAt: null,
        })));
        await publishNotifications(manager, notifications);
      }
      return (await this.present(manager, [await this.findProduct(manager, id)]))[0];
    });
  }

  async saveProduct(input: AdminProductInput, actorId: string, id?: string) {
    return AppDataSource.transaction(async manager => {
      await lockCatalog(manager);
      const repo = manager.getRepository(CatalogProduct);
      const product = id ? await this.findProduct(manager, id) : repo.create({
        description: null, barcode: null, presentation: null, dose: null, unit: null, category: null, laboratory: null,
      });
      const before = id ? snapshot(product) : null;
      const { categoryId, laboratoryId, ...fields } = input;
      Object.assign(product, fields);
      if (categoryId !== undefined) {
        product.category = categoryId ? await manager.findOneBy(Category, { id: categoryId }) : null;
        if (categoryId && !product.category) throw new AppError(400, 'Category not found');
      }
      if (laboratoryId !== undefined) {
        product.laboratory = laboratoryId ? await manager.findOneBy(Laboratory, { id: laboratoryId }) : null;
        if (laboratoryId && !product.laboratory) throw new AppError(400, 'Laboratory not found');
      }
      if (!product.name) throw new AppError(400, 'Product name is required');
      const identityChanged = !before || ['name', 'presentation', 'dose', 'unit', 'laboratoryId']
        .some(key => before[key as keyof typeof before] !== snapshot(product)[key as keyof typeof before]);
      if (product.barcode && (!before || before.barcode !== product.barcode)) {
        const barcode = repo.createQueryBuilder('product').where('product.barcode = :barcode', { barcode: product.barcode });
        if (id) barcode.andWhere('product.id <> :id', { id });
        if (await barcode.getOne()) throw new AppError(409, 'Barcode already exists');
      }
      if (identityChanged) {
        const duplicate = repo.createQueryBuilder('product').leftJoin('product.laboratory', 'laboratory')
          .where(catalogIdentitySQL('product.name') + ' = :name', { name: catalogIdentity(product.name) })
          .andWhere(catalogIdentitySQL('product.presentation') + ' = :presentation', { presentation: catalogIdentity(product.presentation ?? '') })
          .andWhere('product.dose IS NOT DISTINCT FROM :dose', { dose: product.dose ?? null })
          .andWhere(catalogUnitSQL('product.unit') + ' = :unit', { unit: catalogIdentity(product.unit ?? '') })
          .andWhere('laboratory.id IS NOT DISTINCT FROM CAST(:laboratoryId AS uuid)', { laboratoryId: product.laboratory?.id ?? null });
        if (id) duplicate.andWhere('product.id <> :id', { id });
        if (await duplicate.getOne()) throw new AppError(409, 'Matching product already exists');
      }
      const saved = await repo.save(product);
      await audit(manager, actorId, 'CatalogProduct', saved.id, id ? 'CATALOG_PRODUCT_UPDATED' : 'CATALOG_PRODUCT_CREATED', before, snapshot(saved));
      return (await this.present(manager, [await this.findProduct(manager, saved.id)]))[0];
    });
  }

  async references(kind: ReferenceKind, filters: AdminReferencePage) {
    return AppDataSource.transaction('REPEATABLE READ', async manager => {
      const qb = manager.getRepository(referenceEntity(kind)).createQueryBuilder('reference');
      if (filters.search) qb.where(normalizeCatalogSearchField('reference.name') + ' LIKE :term',
        { term: inventorySearchPattern(filters.search) });
      const total = await qb.getCount();
      const page = Math.min(filters.page, Math.max(1, Math.ceil(total / filters.limit)));
      const data = await qb.orderBy('reference.name', filters.order, 'NULLS LAST').addOrderBy('reference.id', 'ASC')
        .skip((page - 1) * filters.limit).take(filters.limit).getMany();
      return { data, pagination: pagination(page, filters.limit, total) };
    });
  }

  async saveReference(kind: ReferenceKind, name: string, actorId: string, id?: string) {
    return AppDataSource.transaction(async manager => {
      await lockCatalog(manager);
      const repo = manager.getRepository(referenceEntity(kind));
      const reference = id ? await repo.findOneBy({ id }) : repo.create();
      if (!reference) throw new AppError(404, 'Catalog reference not found');
      const before = id ? { name: reference.name } : null;
      if (!before || catalogIdentity(before.name ?? '') !== catalogIdentity(name)) {
        const duplicate = repo.createQueryBuilder('reference')
          .where(catalogIdentitySQL('reference.name') + ' = :name', { name: catalogIdentity(name) });
        if (id) duplicate.andWhere('reference.id <> :id', { id });
        if (await duplicate.getOne()) throw new AppError(409, 'Catalog reference already exists');
      }
      reference.name = name;
      const saved = await repo.save(reference);
      const entityType = kind === 'categories' ? 'Category' : 'Laboratory';
      await audit(manager, actorId, entityType, saved.id, id ? 'CATALOG_REFERENCE_UPDATED' : 'CATALOG_REFERENCE_CREATED', before, { name });
      return saved;
    });
  }
}
