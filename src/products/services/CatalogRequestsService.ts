import { catalogIdentity, catalogIdentitySQL, catalogUnitSQL, canonicalCatalogUnit, normalizeCatalogPayload } from './catalog-normalization';
import { applyReviewImages, type ReviewImageSelection } from '@/media/services/ReviewImageSelection';
import { attachStagedImages, approveExistingProductImages } from '@/media/services/RequestImageService';
import { In } from 'typeorm';
import { presentCatalogRequest } from './catalog-request-presentation';
import { normalizeCatalogSearchField, inventorySearchPattern } from './inventory-search';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { AuditLog } from '@/audit/models/AuditLog';
import { Pharmacy } from '@/pharmacies/models/Pharmacy';
import { User } from '@/users/models/User';
import { Notification } from '@/notifications/models/Notification';
import { publishNotifications } from '@/notifications/realtime/notification-publisher';
import { PharmacyProduct } from '../models/PharmacyProduct';
import { Category } from '../models/Category';
import { Laboratory } from '../models/Laboratory';
import { CatalogProduct } from '../models/CatalogProduct';
import { CatalogRequest, CatalogRequestStatus, CatalogRequestType } from '../models/CatalogRequest';
import { CreateCatalogRequestDTO, ReviewCatalogRequestDTO, CatalogRequestPageQuery, CatalogReferenceSearchQuery } from '../dtos/catalog-request.dto';
import { ProductActor } from './ProductsService';
import { CreateCatalogRequestSchema } from '../dtos/catalog-request.dto';

type ProductPayload = {
  name: string; description?: string; barcode?: string; presentation?: string;
  dose?: number; unit?: string; laboratoryId?: string; categoryId?: string; parentRequestId?: string;
};

export class CatalogRequestsService {
  async create(data: CreateCatalogRequestDTO, actor: ProductActor): Promise<CatalogRequest> {
    if (actor.role !== 'PHARMACIST' || !actor.pharmacyId) throw new AppError(403, 'Pharmacy access required');
    return AppDataSource.transaction(async manager => {
      const pharmacy = await manager.findOneBy(Pharmacy, { id: actor.pharmacyId! });
      if (!pharmacy) throw new AppError(404, 'Pharmacy not found');
      const user = await manager.findOneBy(User, { id: actor.id });
      if (!user) throw new AppError(401, 'User not found');
      if (data.type === CatalogRequestType.PRODUCT) {
        if (data.payload.laboratoryId && data.payload.parentRequestId) throw new AppError(400, 'Choose one laboratory reference');
        if (data.payload.laboratoryId && !await manager.findOneBy(Laboratory, { id: data.payload.laboratoryId })) throw new AppError(400, 'Laboratory not found');
        if (data.payload.categoryId && !await manager.findOneBy(Category, { id: data.payload.categoryId })) throw new AppError(400, 'Category not found');
        if (data.payload.barcode && await manager.findOneBy(CatalogProduct, { barcode: data.payload.barcode })) throw new AppError(409, 'Barcode already exists');
      }
      if (data.type === CatalogRequestType.PRODUCT && data.payload.unit?.trim() && !canonicalCatalogUnit(data.payload.unit)) {
        throw new AppError(400, 'Unsupported product unit', undefined, 'CATALOG_UNIT_INVALID');
      }
      let parentRequest: CatalogRequest | null = null;
      if (data.type === CatalogRequestType.PRODUCT && data.payload.parentRequestId) {
        parentRequest = await manager.findOne(CatalogRequest, {
          where: { id: data.payload.parentRequestId },
          relations: { pharmacy: true },
        });
        if (!parentRequest || parentRequest.type !== CatalogRequestType.LABORATORY ||
            parentRequest.pharmacy.id !== pharmacy.id || parentRequest.status === CatalogRequestStatus.REJECTED) {
          throw new AppError(400, 'Invalid related laboratory request');
        }
      }
      const repo = manager.getRepository(CatalogRequest);
      // Serialize new requests from the same pharmacy to reject duplicate pending submissions.
      await manager.query('SELECT pg_advisory_xact_lock(74321002, hashtext($1))', [pharmacy.id]);
      if (data.type === CatalogRequestType.PRODUCT_IMAGES) {
        const listing = await manager.getRepository(PharmacyProduct).findOne({
          where: { pharmacy: { id: pharmacy.id }, product: { id: data.payload.productId } },
          relations: { product: true },
        });
        if (!listing) throw new AppError(404, 'Product not listed in your pharmacy');
        data = { ...data, payload: { productId: listing.product.id, name: listing.product.name } };
      }
      if (data.type === CatalogRequestType.LABORATORY || data.type === CatalogRequestType.CATEGORY) {
        const entity = data.type === CatalogRequestType.LABORATORY ? Laboratory : Category;
        const exists = await manager.getRepository(entity).createQueryBuilder('reference')
          .where(catalogIdentitySQL('reference.name') + ' = :name', { name: catalogIdentity(data.payload.name) }).getOne();
        if (exists) throw new AppError(409, 'Reference already exists in catalog', undefined, 'CATALOG_REFERENCE_EXISTS');
      }
      const duplicate = repo.createQueryBuilder('request')
        .where('request."pharmacyId" = :pharmacyId AND request.status = :status AND request.type = :type',
          { pharmacyId: pharmacy.id, status: CatalogRequestStatus.PENDING, type: data.type });
      if (data.type === CatalogRequestType.PRODUCT_IMAGES) {
        duplicate.andWhere("request.payload->>'productId' = :productId", { productId: data.payload.productId });
      } else if (data.type === CatalogRequestType.PRODUCT && data.payload.barcode) {
        duplicate.andWhere("request.payload->>'barcode' = :barcode", { barcode: data.payload.barcode });
      } else {
        duplicate.andWhere(catalogIdentitySQL("request.payload->>'name'") + ' = :name', { name: catalogIdentity(data.payload.name) });
        if (data.type === CatalogRequestType.PRODUCT) {
          for (const key of ['presentation', 'dose', 'unit', 'laboratoryId', 'parentRequestId'] as const) {
            const field = "request.payload->>'" + key + "'";
            const value = String(data.payload[key] ?? '');
            duplicate.andWhere((key === 'unit' ? catalogUnitSQL(field) : catalogIdentitySQL(field)) + ' = :' + key,
              { [key]: catalogIdentity(key === 'unit' ? canonicalCatalogUnit(value) ?? value : value) });
          }
        }
      }
      if (await duplicate.getOne()) throw new AppError(409, 'A matching request is already pending', undefined, 'CATALOG_REQUEST_DUPLICATE');
      const request = await repo.save(repo.create({
        type: data.type, status: CatalogRequestStatus.PENDING,
        payload: data.payload, pharmacy, requestedBy: user, parentRequest,
      }));
      if (data.type === CatalogRequestType.PRODUCT || data.type === CatalogRequestType.PRODUCT_IMAGES) {
        await attachStagedImages(manager, request.id, actor.id, data.imageIds ?? []);
      }
      const administrators = await manager.getRepository(User).createQueryBuilder('user')
        .innerJoin('user.role', 'role').where('role.code = :role', { role: 'ADMIN' }).getMany();
      if (administrators.length) {
        const notifications = await manager.getRepository(Notification).save(administrators.map(admin => ({
        userId: admin.id, type: 'CATALOG_REQUEST_PENDING', title: 'Nueva solicitud de catálogo',
        message: `Hay una solicitud de ${request.type.toLowerCase()} pendiente de revisión: ${String(data.payload.name)}`,
        catalogRequestId: request.id, readAt: null,
      })));
        await publishNotifications(manager, notifications);
      }
      await manager.getRepository(AuditLog).save({
        action: 'CATALOG_REQUEST_CREATED', entityType: 'CatalogRequest', entityId: request.id,
        userId: actor.id, pharmacyId: pharmacy.id, newValues: { type: request.type, status: request.status },
      });
      return request;
    });
  }

  async findPage(actor: ProductActor, filters: CatalogRequestPageQuery) {
    if (actor.role !== 'ADMIN' && (actor.role !== 'PHARMACIST' || !actor.pharmacyId)) throw new AppError(403, 'Catalog access denied');
    return AppDataSource.transaction('REPEATABLE READ', async manager => {
      const owned = manager.getRepository(CatalogRequest).createQueryBuilder('request');
      if (actor.role !== 'ADMIN') owned.where('request."pharmacyId" = :pharmacyId', { pharmacyId: actor.pharmacyId });
      if (filters.pharmacyId) {
        if (actor.role !== 'ADMIN') throw new AppError(403, 'Admin access required for pharmacy filter');
        owned.andWhere('request."pharmacyId" = :filterPharmacyId', { filterPharmacyId: filters.pharmacyId });
      }
      const counts = await owned.clone().select('request.status', 'status').addSelect('COUNT(*)', 'count')
        .groupBy('request.status').getRawMany<{ status: CatalogRequestStatus; count: string }>();
      const summary = { PENDING: 0, APPROVED: 0, REJECTED: 0 };
      for (const row of counts) summary[row.status] = Number(row.count);
      const matching = owned.clone();
      if (filters.status) matching.andWhere('request.status = :status', { status: filters.status });
      if (filters.type) matching.andWhere('request.type = :type', { type: filters.type });
      if (filters.search) {
        if (actor.role === 'ADMIN') {
          matching.leftJoin('request.pharmacy', 'searchPharmacy');
          matching.andWhere('(strpos(' + normalizeCatalogSearchField("request.payload->>'name'") + ', ' + normalizeCatalogSearchField(':search') + ') > 0 OR strpos(' + normalizeCatalogSearchField('searchPharmacy.name') + ', ' + normalizeCatalogSearchField(':search') + ') > 0)', { search: filters.search });
        } else {
          matching.andWhere("strpos(" + normalizeCatalogSearchField("request.payload->>'name'") + ", " + normalizeCatalogSearchField(':search') + ") > 0", { search: filters.search });
        }
      }
      const total = await matching.getCount();
      const totalPages = Math.ceil(total / filters.limit);
      const page = Math.min(filters.page, Math.max(1, totalPages));
      const direction = filters.sort === 'oldest' ? 'ASC' : 'DESC';
      const requests = total ? await matching.leftJoinAndSelect('request.pharmacy', 'pharmacy')
        .leftJoinAndSelect('request.parentRequest', 'parent')
        .orderBy('request.createdAt', direction).addOrderBy('request.id', direction)
        .skip((page - 1) * filters.limit).take(filters.limit).getMany() : [];
      const ids = (key: string) => [...new Set(requests.flatMap(r => [r.payload[key], r.reviewedPayload?.[key]]).filter((id): id is string =>
        typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))];
      const labs = await manager.findBy(Laboratory, { id: In(ids('laboratoryId')) });
      const categories = await manager.findBy(Category, { id: In(ids('categoryId')) });
      return { requests: requests.map(request => ({
        ...presentCatalogRequest(request),
        laboratoryName: labs.find(lab => lab.id === request.payload.laboratoryId)?.name ?? null,
        categoryName: categories.find(category => category.id === request.payload.categoryId)?.name ?? null,
        reviewedLaboratoryName: labs.find(lab => lab.id === request.reviewedPayload?.laboratoryId)?.name ?? null,
        reviewedCategoryName: categories.find(category => category.id === request.reviewedPayload?.categoryId)?.name ?? null,
      })), page, limit: filters.limit, total, totalPages, summary };
    });
  }

  async searchReferences(actor: ProductActor, filters: CatalogReferenceSearchQuery) {
    if (actor.role !== 'ADMIN' && (actor.role !== 'PHARMACIST' || !actor.pharmacyId)) throw new AppError(403, 'Catalog access denied');
    const entity = filters.type === 'LABORATORY' ? Laboratory : Category;
    const rows = await AppDataSource.getRepository(entity).createQueryBuilder('reference')
      .select(['reference.id', 'reference.name'])
      .where(normalizeCatalogSearchField('reference.name') + ' LIKE :pattern', { pattern: inventorySearchPattern(filters.search) })
      .orderBy('reference.name', 'ASC').addOrderBy('reference.id', 'ASC')
      .skip((filters.page - 1) * filters.limit).take(filters.limit + 1).getMany();
    return { data: rows.slice(0, filters.limit), pagination: { page: filters.page, limit: filters.limit, hasMore: rows.length > filters.limit && filters.page < 100 } };
  }

  async list(actor: ProductActor, status?: CatalogRequestStatus): Promise<CatalogRequest[]> {
    if (actor.role !== 'ADMIN' && (actor.role !== 'PHARMACIST' || !actor.pharmacyId)) {
      throw new AppError(403, 'Catalog access denied');
    }
    return AppDataSource.getRepository(CatalogRequest).find({
      where: {
        ...(status ? { status } : {}),
        ...(actor.role !== 'ADMIN' ? { pharmacy: { id: actor.pharmacyId! } } : {}),
      },
      relations: { pharmacy: true, parentRequest: true },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  async review(id: string, data: ReviewCatalogRequestDTO, actor: ProductActor): Promise<CatalogRequest> {
    if (actor.role !== 'ADMIN') throw new AppError(403, 'Admin access required');
    return AppDataSource.transaction(async manager => {
      const repo = manager.getRepository(CatalogRequest);
      const request = await repo.createQueryBuilder('request')
        .setLock('pessimistic_write')
        .where('request.id = :id', { id })
        .getOne();
      if (!request) throw new AppError(404, 'Request not found');
      if (request.status !== CatalogRequestStatus.PENDING) throw new AppError(409, 'Request already reviewed');
      let appliedImages: ReviewImageSelection | undefined;
      if (data.decision === 'APPROVE' && data.imageSelection) {
        if (request.type !== CatalogRequestType.PRODUCT && request.type !== CatalogRequestType.PRODUCT_IMAGES)
          throw new AppError(400, 'Image selection is only allowed for product requests');
        if (request.type === CatalogRequestType.PRODUCT_IMAGES && !data.imageSelection.imageIds.length)
          throw new AppError(400, 'At least one image is required');
        appliedImages = await applyReviewImages(manager, request.id, actor.id, data.imageSelection);
      }
      // Only creation needs a valid corrected payload. Rejection and linking also
      // work for older requests containing invalid or obsolete fields.
      let name = String(request.payload.name ?? '').trim();
      request.reviewNotes = data.notes?.trim() || null;
      if (request.type === CatalogRequestType.PRODUCT_IMAGES && data.decision === 'LINK') {
        throw new AppError(400, 'Image proposals cannot change the target product');
      }
      if (request.type === CatalogRequestType.PRODUCT_IMAGES && data.decision === 'APPROVE') {
        if (data.payload) throw new AppError(400, 'Image proposals cannot change product data');
        const productId = String(request.payload.productId);
        const result = await approveExistingProductImages(manager, request.id, productId);
        name = result.product.name;
        request.reviewedPayload = { name, productId, imageIds: result.imageIds };
        request.resolvedEntityId = productId;
        request.resolution = 'LINKED';
        request.status = CatalogRequestStatus.APPROVED;
      } else if (data.decision === 'APPROVE') {
        const validated = CreateCatalogRequestSchema.safeParse({ type: request.type, payload: data.payload ?? request.payload });
        if (!validated.success) throw new AppError(400, 'Invalid catalog request payload');
        const payload = normalizeCatalogPayload(validated.data.payload);
        name = String(payload.name ?? '').trim();
        if (name.length < 2) throw new AppError(400, 'Request has no name');
        if (request.type === CatalogRequestType.PRODUCT && typeof payload.unit === 'string' && !canonicalCatalogUnit(payload.unit)) {
          throw new AppError(400, 'Unsupported product unit', undefined, 'CATALOG_UNIT_INVALID');
        }
        request.reviewedPayload = payload;
        request.resolution = 'CREATED';
        // Serialize catalog creation across distinct requests to avoid race duplicates.
        await manager.query('SELECT pg_advisory_xact_lock($1)', [74321001]);
        if (request.type === CatalogRequestType.LABORATORY) {
          const exists = await manager.getRepository(Laboratory)
            .createQueryBuilder('laboratory').where(catalogIdentitySQL('laboratory.name') + ' = :name', { name: catalogIdentity(name) }).getOne();
          if (exists) throw new AppError(409, 'Laboratory already exists');
          const created = await manager.save(Laboratory, manager.create(Laboratory, { name }));
          request.resolvedEntityId = created.id;
        } else if (request.type === CatalogRequestType.CATEGORY) {
          const exists = await manager.getRepository(Category)
            .createQueryBuilder('category').where(catalogIdentitySQL('category.name') + ' = :name', { name: catalogIdentity(name) }).getOne();
          if (exists) throw new AppError(409, 'Category already exists');
          const created = await manager.save(Category, manager.create(Category, { name }));
          request.resolvedEntityId = created.id;
        } else {
          const productData = payload as ProductPayload;
          // Match normalized identity even when no barcode is supplied.
          const identity = await manager.getRepository(CatalogProduct).createQueryBuilder('product')
            .leftJoin('product.laboratory', 'laboratory')
            .where(catalogIdentitySQL('product.name') + ' = :name', { name: catalogIdentity(name) })
            .andWhere(catalogIdentitySQL('product.presentation') + ' = :presentation', { presentation: catalogIdentity(productData.presentation ?? '') })
            .andWhere('product.dose IS NOT DISTINCT FROM :dose', { dose: productData.dose ?? null })
            .andWhere(catalogUnitSQL('product.unit') + ' = :unit', { unit: catalogIdentity(productData.unit ?? '') });
          if (productData.barcode) {
            const exists = await manager.findOneBy(CatalogProduct, { barcode: productData.barcode });
            if (exists) throw new AppError(409, 'Barcode already exists');
          }
          let laboratoryId = productData.laboratoryId;
          if (productData.laboratoryId && productData.parentRequestId) throw new AppError(400, 'Choose one laboratory reference');
          if (productData.parentRequestId) {
            if (productData.parentRequestId !== request.payload.parentRequestId) throw new AppError(400, 'Cannot change related laboratory request');
            const parent = await repo.findOne({ where: { id: productData.parentRequestId } });
            if (!parent || parent.type !== CatalogRequestType.LABORATORY ||
                parent.status !== CatalogRequestStatus.APPROVED) {
              throw new AppError(409, 'Related laboratory request must be approved first');
            }
            const labName = String(parent.reviewedPayload?.name ?? parent.payload.name ?? '').trim();
            const lab = parent.resolvedEntityId
              ? await manager.findOneBy(Laboratory, { id: parent.resolvedEntityId })
              : await manager.getRepository(Laboratory).createQueryBuilder('laboratory')
                .where(catalogIdentitySQL('laboratory.name') + ' = :name', { name: catalogIdentity(labName) }).getOne();
            if (!lab) throw new AppError(409, 'Approved laboratory not found');
            laboratoryId = lab.id;
          }
          if (laboratoryId && !await manager.findOneBy(Laboratory, { id: laboratoryId })) {
            throw new AppError(400, 'Laboratory not found');
          }
          if (productData.categoryId && !await manager.findOneBy(Category, { id: productData.categoryId })) {
            throw new AppError(400, 'Category not found');
          }
          identity.andWhere('product.laboratoryId IS NOT DISTINCT FROM :labId', { labId: laboratoryId ?? null });
          if (await identity.getOne()) throw new AppError(409, 'Catalog product already exists');
          const createdProduct = await manager.save(CatalogProduct, manager.create(CatalogProduct, {
            name: productData.name, description: productData.description ?? null,
            barcode: productData.barcode ?? null, presentation: productData.presentation ?? null,
            dose: productData.dose ?? null, unit: productData.unit ?? null,
            laboratory: laboratoryId ? { id: laboratoryId } as Laboratory : null,
            category: productData.categoryId ? { id: productData.categoryId } as Category : null,
          }));
          request.resolvedEntityId = createdProduct.id;
          request.reviewedPayload = { ...payload, ...(laboratoryId ? { laboratoryId } : {}) };
          delete request.reviewedPayload.parentRequestId;
          if (appliedImages) request.reviewedPayload.imageIds = appliedImages.imageIds;
          // Promote approved request images atomically with the catalog product.
          await manager.query('UPDATE "product_images" SET "productId" = $1, "requestId" = NULL WHERE "requestId" = $2', [createdProduct.id, request.id]);
          // The requesting pharmacy receives a private, inactive draft listing.
          // Price and stock must be configured before public availability.
          const requestPharmacy = await manager.getRepository(CatalogRequest).findOne({
            where: { id: request.id }, relations: { pharmacy: true },
          });
          if (!requestPharmacy?.pharmacy) throw new AppError(404, 'Request pharmacy not found');
          await manager.save(PharmacyProduct, manager.create(PharmacyProduct, {
            pharmacy: requestPharmacy.pharmacy, product: createdProduct, price: null, quantity: 0, active: false,
          }));
        }
        request.status = CatalogRequestStatus.APPROVED;
      } else if (data.decision === 'LINK') {
        await manager.query('SELECT pg_advisory_xact_lock($1)', [74321001]);
        if (request.type === CatalogRequestType.PRODUCT) {
          const product = await manager.findOne(CatalogProduct, { where: { id: data.entityId }, relations: { laboratory: true, category: true } });
          if (!product) throw new AppError(404, 'Catalog product not found');
          if (!product.active) throw new AppError(409, 'Catalog product disabled', undefined, 'CATALOG_PRODUCT_DISABLED');
          const source = await repo.findOne({ where: { id: request.id }, relations: { pharmacy: true } });
          if (!source?.pharmacy) throw new AppError(404, 'Request pharmacy not found');
          // A link must not replace an existing listing or change stock/price.
          await manager.query(`INSERT INTO "pharmacy_products" ("pharmacyId", "productId", price, quantity, active)
            VALUES ($1, $2, NULL, 0, false) ON CONFLICT ("pharmacyId", "productId") DO NOTHING`, [source.pharmacy.id, product.id]);
          request.reviewedPayload = {
            name: product.name, description: product.description, barcode: product.barcode,
            presentation: product.presentation, dose: product.dose, unit: product.unit,
            laboratoryId: product.laboratory?.id ?? null, categoryId: product.category?.id ?? null,
          };
          // Proposed images must not silently replace the existing product's images.
          await manager.query(`UPDATE "media_assets" SET "state" = 'deleting' WHERE "id" IN (SELECT "assetId" FROM "product_images" WHERE "requestId" = $1)`, [request.id]);
          await manager.query('DELETE FROM "product_images" WHERE "requestId" = $1', [request.id]);
        } else {
          const reference = request.type === CatalogRequestType.LABORATORY
            ? await manager.findOneBy(Laboratory, { id: data.entityId })
            : await manager.findOneBy(Category, { id: data.entityId });
          if (!reference?.name) throw new AppError(404, 'Catalog reference not found');
          request.reviewedPayload = { name: reference.name };
        }
        request.resolvedEntityId = data.entityId;
        request.resolution = 'LINKED';
        request.status = CatalogRequestStatus.APPROVED;
        name = String(request.reviewedPayload.name);
      } else {
        await manager.query(`UPDATE "media_assets" SET "state" = 'deleting' WHERE "id" IN (SELECT "assetId" FROM "product_images" WHERE "requestId" = $1)`, [request.id]);
        await manager.query('DELETE FROM "product_images" WHERE "requestId" = $1', [request.id]);
        request.status = CatalogRequestStatus.REJECTED;
        request.rejectionReason = data.reason;
      }
      request.reviewedBy = { id: actor.id } as User;
      request.reviewedAt = new Date();
      await repo.save(request);
      const requester = await manager.getRepository(CatalogRequest).createQueryBuilder('catalogRequest')
        .innerJoinAndSelect('catalogRequest.requestedBy', 'requestedBy')
        .where('catalogRequest.id = :id', { id: request.id }).getOne();
      if (!requester) throw new AppError(404, 'Request author not found');
      const requesterNotification = await manager.getRepository(Notification).save({
        userId: requester.requestedBy.id,
        type: request.status === CatalogRequestStatus.APPROVED ? 'CATALOG_REQUEST_APPROVED' : 'CATALOG_REQUEST_REJECTED',
        title: request.status === CatalogRequestStatus.APPROVED ? 'Solicitud aprobada' : 'Solicitud rechazada',
        message: request.status === CatalogRequestStatus.APPROVED
          ? `Se aprobó tu solicitud de ${request.type.toLowerCase()}: ${name}`
          : `Se rechazó tu solicitud de ${request.type.toLowerCase()}: ${name}. Motivo: ${request.rejectionReason}`,
        catalogRequestId: request.id, readAt: null,
      });
      await publishNotifications(manager, requesterNotification);
      await manager.getRepository(AuditLog).save({
        action: request.status === CatalogRequestStatus.APPROVED ? 'CATALOG_REQUEST_APPROVED' : 'CATALOG_REQUEST_REJECTED',
        entityType: 'CatalogRequest', entityId: request.id, userId: actor.id,
        oldValues: { payload: request.payload, status: CatalogRequestStatus.PENDING, ...(appliedImages ? { imageIds: appliedImages.originalIds } : {}) },
        newValues: { type: request.type, status: request.status, reason: request.rejectionReason, reviewedPayload: request.reviewedPayload, reviewNotes: request.reviewNotes, resolvedEntityId: request.resolvedEntityId, resolution: request.resolution },
      });
      return request;
    });
  }
}
