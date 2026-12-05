import { PROPOSAL_IMAGE_LIMIT } from './RequestImageService';
import { AuditLog } from '@/audit/models/AuditLog';
import AppDataSource from '@/data-source';
import { EntityManager } from 'typeorm';
import { AppError } from '@/middleware/error.middleware';
import { AuthRequest } from '@/middleware/auth.middleware';
import { CatalogProduct } from '@/products/models/CatalogProduct';
import { CatalogRequest, CatalogRequestStatus, CatalogRequestType } from '@/products/models/CatalogRequest';
import { Pharmacy } from '@/pharmacies/models/Pharmacy';
import { MediaAsset } from '../models/MediaAsset';
import { ProductImage } from '../models/ProductImage';
import { MediaService } from './MediaService';
import { getStorageProvider } from '../factories/StorageProviderFactory';

type Actor = NonNullable<AuthRequest['user']>;
type Owner = 'product' | 'request';
type Slot = 'logo' | 'cover';
export const publicMediaPath = (id: string | null | undefined) => id ? '/api/media/public/' + id : null;
const privateMediaPath = (id: string) => '/api/media/' + id;
const media = new MediaService();
const maxImages = 8;

async function checkOwner(manager: EntityManager, owner: Owner, id: string, actor: Actor, lock = false) {
  if (owner === 'product') {
    if (actor.role !== 'ADMIN') throw new AppError(403, 'Admin access required');
    const product = await manager.findOne(CatalogProduct, { where: { id }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!product) throw new AppError(404, 'Catalog product not found');
    return;
  }
  const request = await manager.findOne(CatalogRequest, { where: { id }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
  if (!request || ![CatalogRequestType.PRODUCT, CatalogRequestType.PRODUCT_IMAGES].includes(request.type)) throw new AppError(404, 'Product request not found');
  if (actor.role !== 'ADMIN') {
    const permitted = actor.role === 'PHARMACIST' && actor.pharmacyId &&
      await manager.getRepository(CatalogRequest).existsBy({ id, pharmacy: { id: actor.pharmacyId } });
    if (!permitted) throw new AppError(404, 'Product request not found');
  }
  if (request.status !== CatalogRequestStatus.PENDING) throw new AppError(409, 'Request already reviewed');
}
function ownerWhere(owner: Owner, id: string) { return owner === 'product' ? { productId: id } : { requestId: id }; }
async function publish(manager: EntityManager, id: string) {
  const asset = await manager.findOne(MediaAsset, { where: { id }, lock: { mode: 'pessimistic_write' } });
  if (!asset || asset.state !== 'staged') throw new AppError(409, 'Upload no longer available');
  await manager.update(MediaAsset, id, { state: 'ready' });
}
async function detach(manager: EntityManager, id: string) {
  await manager.update(MediaAsset, id, { state: 'deleting' });
}
async function audit(manager: EntityManager, actor: Actor, action: string, owner: string, id: string, values: Record<string, unknown>) {
  await manager.save(AuditLog, { userId: actor.id, pharmacyId: actor.pharmacyId, action,
    entityType: owner, entityId: id, newValues: values });
}
function serialize(row: ProductImage) {
  return { id: row.assetId, position: row.position,
    imageUrl: row.productId ? publicMediaPath(row.assetId) : privateMediaPath(row.assetId) };
}
export class CatalogMediaService {
  async gallery(owner: Owner, id: string, actor: Actor) {
    await checkOwner(AppDataSource.manager, owner, id, actor);
    return (await AppDataSource.getRepository(ProductImage).find({ where: ownerWhere(owner, id), order: { position: 'ASC' } })).map(serialize);
  }
  async add(owner: Owner, id: string, actor: Actor, input: Buffer) {
    await checkOwner(AppDataSource.manager, owner, id, actor);
    const assetId = await media.stage(actor.id, input, 'product');
    return AppDataSource.transaction(async manager => {
      await checkOwner(manager, owner, id, actor, true);
      const repo = manager.getRepository(ProductImage);
      const rows = await repo.findBy(ownerWhere(owner, id));
      if (rows.length >= (owner === 'request' ? PROPOSAL_IMAGE_LIMIT : maxImages)) throw new AppError(409, 'Gallery is full');
      // Use the first available slot; explicit ordering is supported separately.
      const position = Array.from({ length: maxImages }, (_, i) => i).find(i => !rows.some(row => row.position === i))!;
      await publish(manager, assetId);
      const row = await repo.save({ assetId, productId: owner === 'product' ? id : null,
        requestId: owner === 'request' ? id : null, position });
      await audit(manager, actor, 'MEDIA_IMAGE_ADDED', owner, id, { assetId });
      return serialize(row);
    });
  }
  async remove(owner: Owner, id: string, assetId: string, actor: Actor) {
    await AppDataSource.transaction(async manager => {
      await checkOwner(manager, owner, id, actor, true);
      const row = await manager.findOneBy(ProductImage, { ...ownerWhere(owner, id), assetId });
      if (!row) throw new AppError(404, 'Image not found');
      await manager.delete(ProductImage, assetId); await detach(manager, assetId);
      const repo = manager.getRepository(ProductImage);
      const remaining = await repo.find({ where: ownerWhere(owner, id), order: { position: 'ASC' } });
      for (let position = 0; position < remaining.length; position++) {
        if (remaining[position].position !== position) await repo.update(remaining[position].assetId, { position });
      }
      await audit(manager, actor, 'MEDIA_IMAGE_REMOVED', owner, id, { assetId });
    });
    await media.tryCleanup(assetId);
  }
  async reorder(owner: Owner, id: string, ids: string[], actor: Actor) {
    return AppDataSource.transaction(async manager => {
      await checkOwner(manager, owner, id, actor, true);
      const repo = manager.getRepository(ProductImage);
      const rows = await repo.findBy(ownerWhere(owner, id));
      if (ids.length !== rows.length || new Set(ids).size !== ids.length || ids.some(assetId => !rows.some(row => row.assetId === assetId))) {
        throw new AppError(400, 'Order must contain every gallery image exactly once');
      }
      // Remove and reinsert only association rows to avoid intermediate unique collisions.
      if (rows.length) await repo.delete(ownerWhere(owner, id));
      const ordered = ids.map((assetId, position) => ({ assetId, position,
        productId: owner === 'product' ? id : null, requestId: owner === 'request' ? id : null }));
      if (ordered.length) await repo.insert(ordered);
      await audit(manager, actor, 'MEDIA_IMAGE_REORDERED', owner, id, { imageIds: ids });
      return ordered.map(row => serialize(row as ProductImage));
    });
  }
  async replace(owner: Owner, id: string, previous: string, actor: Actor, input: Buffer) {
    await checkOwner(AppDataSource.manager, owner, id, actor);
    const assetId = await media.stage(actor.id, input, 'product');
    const result = await AppDataSource.transaction(async manager => {
      await checkOwner(manager, owner, id, actor, true);
      const row = await manager.findOneBy(ProductImage, { ...ownerWhere(owner, id), assetId: previous });
      if (!row) throw new AppError(404, 'Image not found');
      await publish(manager, assetId);
      await manager.delete(ProductImage, previous);
      const saved = await manager.save(ProductImage, { assetId, productId: row.productId, requestId: row.requestId, position: row.position });
      await detach(manager, previous);
      await audit(manager, actor, 'MEDIA_IMAGE_REPLACED', owner, id, { assetId, previous });
      return serialize(saved);
    });
    await media.tryCleanup(previous); return result;
  }
  private async pharmacy(manager: EntityManager, id: string, actor: Actor, lock = false) {
    if (actor.role !== 'ADMIN' && (actor.role !== 'PHARMACIST' || actor.pharmacyId !== id)) throw new AppError(403, 'Pharmacy access denied');
    const pharmacy = await manager.findOne(Pharmacy, { where: { id }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!pharmacy) throw new AppError(404, 'Pharmacy not found');
    return pharmacy;
  }
  async setPharmacy(id: string, slot: Slot, actor: Actor, input?: Buffer) {
    await this.pharmacy(AppDataSource.manager, id, actor);
    const assetId = input ? await media.stage(actor.id, input, slot === 'logo' ? 'pharmacy-logo' : 'pharmacy-cover') : null;
    const field = slot === 'logo' ? 'logoId' : 'coverId';
    const previous = await AppDataSource.transaction(async manager => {
      const pharmacy = await this.pharmacy(manager, id, actor, true);
      if (assetId) await publish(manager, assetId);
      await manager.update(Pharmacy, id, { [field]: assetId });
      if (pharmacy[field]) await detach(manager, pharmacy[field]!);
      await audit(manager, actor, 'MEDIA_PHARMACY_UPDATED', 'Pharmacy', id, { slot, assetId });
      return pharmacy[field];
    });
    if (previous) await media.tryCleanup(previous);
    return { [field]: assetId, [slot + 'Url']: publicMediaPath(assetId) };
  }
  async readPublic(id: string) {
    const asset = await AppDataSource.getRepository(MediaAsset).findOneBy({ id, state: 'ready' });
    if (!asset || asset.category === 'avatar') throw new AppError(404, 'Media not found');
    const [row] = await AppDataSource.query(`SELECT (
      ($2 = 'product' AND EXISTS (SELECT 1 FROM "product_images" WHERE "assetId" = $1 AND "productId" IS NOT NULL)) OR
      ($2 = 'pharmacy-logo' AND EXISTS (SELECT 1 FROM "pharmacies" WHERE "logoId" = $1)) OR
      ($2 = 'pharmacy-cover' AND EXISTS (SELECT 1 FROM "pharmacies" WHERE "coverId" = $1))
    ) AS visible`, [id, asset.category]);
    if (!row.visible) throw new AppError(404, 'Media not found');
    return this.open(asset);
  }
  async readPrivate(id: string, actor: Actor) {
    const asset = await AppDataSource.getRepository(MediaAsset).findOneBy({ id, category: 'product', state: 'ready' });
    if (!asset) throw new AppError(404, 'Media not found');
    const row = await AppDataSource.getRepository(ProductImage).findOneBy({ assetId: id });
    if (!row?.requestId) throw new AppError(404, 'Media not found');
    try { await checkOwner(AppDataSource.manager, 'request', row.requestId, actor); }
    catch (error) { if (error instanceof AppError && [403,404,409].includes(error.statusCode)) throw new AppError(404, 'Media not found'); throw error; }
    return this.open(asset);
  }
  private async open(asset: MediaAsset) {
    try { return { asset, stream: await getStorageProvider(asset.provider).get(asset.storageKey) }; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new AppError(404, 'Media not found'); throw error; }
  }
}
