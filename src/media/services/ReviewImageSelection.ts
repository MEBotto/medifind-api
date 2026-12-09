import { EntityManager, In } from 'typeorm';
import { AppError } from '@/middleware/error.middleware';
import { MediaAsset } from '../models/MediaAsset';
import { ProductImage } from '../models/ProductImage';
import { PROPOSAL_IMAGE_LIMIT } from './RequestImageService';

export type ReviewImageSelection = { originalIds: string[]; imageIds: string[] };

export function planReviewImages(currentIds: string[], selection: ReviewImageSelection) {
  const original = selection.originalIds.map(id => id.toLowerCase());
  const selected = selection.imageIds.map(id => id.toLowerCase());
  if (original.length !== currentIds.length || original.some((id,i) => id !== currentIds[i]))
    throw new AppError(409, 'Proposal images changed', undefined, 'CATALOG_IMAGES_CHANGED');
  if (selected.length > PROPOSAL_IMAGE_LIMIT || new Set(selected).size !== selected.length)
    throw new AppError(400, 'Invalid image selection');
  return {
    selected,
    added: selected.filter(id => !currentIds.includes(id)),
    removed: currentIds.filter(id => !selected.includes(id)),
  };
}

// Caller must hold the request write lock. All mutations roll back with approval.
export async function applyReviewImages(manager: EntityManager, requestId: string, adminId: string, selection: ReviewImageSelection) {
  const images = manager.getRepository(ProductImage);
  const assets = manager.getRepository(MediaAsset);
  const current = await images.find({ where: { requestId }, order: { position: 'ASC' } });
  const originalIds = current.map(row => row.assetId);
  const plan = planReviewImages(originalIds, selection);
  if (plan.added.length) {
    const rows = await assets.createQueryBuilder('asset').where('asset.id IN (:...ids)', { ids: plan.added })
      .orderBy('asset.id', 'ASC').setLock('pessimistic_write').getMany();
    if (rows.length !== plan.added.length || rows.some(row => row.state !== 'staged' || row.category !== 'product' ||
        row.uploadedBy !== adminId || Date.now() - row.createdAt.getTime() >= 86400000) ||
        await images.existsBy({ assetId: In(plan.added) }))
      throw new AppError(409, 'Upload unavailable', undefined, 'CATALOG_IMAGE_UNAVAILABLE');
    await assets.update({ id: In(plan.added) }, { state: 'ready' });
  }
  if (current.length) await images.delete({ requestId });
  if (plan.selected.length) await images.insert(plan.selected.map((assetId, position) => ({ assetId, position, requestId, productId: null })));
  if (plan.removed.length) await assets.update({ id: In(plan.removed) }, { state: 'deleting' });
  return { originalIds, imageIds: plan.selected };
}
