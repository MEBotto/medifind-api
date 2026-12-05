import { EntityManager } from 'typeorm';
import AppDataSource from '@/data-source';
export const publicImageUrl = (id: string | null | undefined) => id ? '/api/media/public/' + id : null;
export function pharmacyImages(pharmacy: { logoId?: string | null; coverId?: string | null }) {
  return { logoUrl: publicImageUrl(pharmacy.logoId), coverUrl: publicImageUrl(pharmacy.coverId) };
}
export async function productImages(ids: string[], manager: EntityManager = AppDataSource.manager) {
  const byId = new Map<string, { id: string; position: number; imageUrl: string }[]>();
  if (!ids.length) return byId;
  const rows: { productId: string; assetId: string; position: number }[] = await manager.query(
    `SELECT i."productId", i."assetId", i."position" FROM "product_images" i
    JOIN "media_assets" m ON m."id" = i."assetId"
    WHERE i."productId" = ANY($1::uuid[]) AND m."state" = 'ready' AND m."category" = 'product'
    ORDER BY i."position"`, [[...new Set(ids)]]);
  for (const row of rows) {
    const images = byId.get(row.productId) ?? [];
    images.push({ id: row.assetId, position: row.position, imageUrl: publicImageUrl(row.assetId)! });
    byId.set(row.productId, images);
  }
  return byId;
}
export function presentProduct<T extends { id: string }>(product: T, galleries: Awaited<ReturnType<typeof productImages>>) {
  const images = galleries.get(product.id) ?? [];
  return { ...product, image: images[0]?.imageUrl ?? null, imageUrl: images[0]?.imageUrl ?? null, images };
}
