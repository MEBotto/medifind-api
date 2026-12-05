import { EntityManager, In } from 'typeorm';
import { AppError } from '@/middleware/error.middleware';
import { MediaAsset } from '../models/MediaAsset';
import { ProductImage } from '../models/ProductImage';
import { CatalogProduct } from '@/products/models/CatalogProduct';

export const PROPOSAL_IMAGE_LIMIT = 5;
// The existing official gallery supports eight positions. Never truncate it.
export const OFFICIAL_IMAGE_LIMIT = 8;
export async function attachStagedImages(manager: EntityManager, requestId: string, actorId: string, imageIds: string[]) {
  if (!imageIds.length) return;
  const ids = imageIds.map(id => id.toLowerCase());
  if (ids.length > PROPOSAL_IMAGE_LIMIT || new Set(ids).size !== ids.length) throw new AppError(400, 'Invalid image selection');
  const assets = manager.getRepository(MediaAsset);
  const rows = await assets.createQueryBuilder('asset').where('asset.id IN (:...ids)', { ids })
    .orderBy('asset.id','ASC').setLock('pessimistic_write').getMany();
  if (rows.length !== ids.length || rows.some(asset => asset.category !== 'product' || asset.state !== 'staged' || asset.uploadedBy !== actorId || Date.now() - asset.createdAt.getTime() >= 86400000)) {
    throw new AppError(409, 'Upload unavailable', undefined, 'CATALOG_IMAGE_UNAVAILABLE');
  }
  await assets.update({ id: In(ids) }, { state: 'ready' });
  await manager.getRepository(ProductImage).insert(ids.map((assetId, position) => ({ assetId, position, requestId, productId: null })));
}
export async function approveExistingProductImages(manager: EntityManager, requestId: string, productId: string) {
  // Same product lock as the existing admin gallery operations.
  const product = await manager.findOne(CatalogProduct, { where: { id: productId }, lock: { mode: 'pessimistic_write' } });
  if (!product) throw new AppError(404, 'Catalog product not found');
  const repo = manager.getRepository(ProductImage);
  const proposed = await repo.find({ where: { requestId }, order: { position: 'ASC' } });
  if (!proposed.length) throw new AppError(409, 'Request has no images');
  const existing = await repo.findBy({ productId });
  const firstPosition = existing.reduce((maximum, row) => Math.max(maximum, row.position + 1), 0);
  const slots = Array.from({ length: Math.max(0, OFFICIAL_IMAGE_LIMIT - firstPosition) }, (_, index) => firstPosition + index);
  if (proposed.length > slots.length) throw new AppError(409, 'Official gallery is full', undefined, 'CATALOG_GALLERY_FULL');
  // Existing images retain their positions, including the primary one.
  for (let index = 0; index < proposed.length; index++) {
    await repo.update(proposed[index].assetId, { requestId: null, productId, position: slots[index] });
  }
  return { product, imageIds: proposed.map(row => row.assetId) };
}
