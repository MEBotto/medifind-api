import { randomUUID } from 'node:crypto';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { User } from '@/users/models/User';
import { logger } from '@/utils/logger';
import { getStorageProvider } from '../factories/StorageProviderFactory';
import { MediaAsset } from '../models/MediaAsset';
import { processImage } from './ImageProcessorService';

const STAGING_TTL = 24 * 60 * 60 * 1000;
export const avatarPath = (id: string | null | undefined) => id ? '/api/media/' + id : null;

export class MediaService {
  async replaceAvatar(userId: string, input: Buffer) {
    const image = await processImage(input, 'avatar');
    const id = randomUUID();
    const provider = process.env.STORAGE_PROVIDER ?? 'local';
    const storage = getStorageProvider(provider);
    const storageKey = 'avatar/' + id + '.webp';
    const assets = AppDataSource.getRepository(MediaAsset);

    // Persist recovery metadata BEFORE writing the file. Interrupted uploads can be swept.
    await assets.insert({ id, provider, storageKey, category: 'avatar', state: 'staged',
      mimeType: image.mimeType, width: image.width, height: image.height,
      size: image.size, checksum: image.checksum, uploadedBy: userId });
    await storage.put(storageKey, image.buffer, image.mimeType);

    const previous = await AppDataSource.transaction(async manager => {
      const users = manager.getRepository(User);
      const user = await users.findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new AppError(401, 'Account no longer available');
      const media = manager.getRepository(MediaAsset);
      const staged = await media.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!staged || staged.state !== 'staged') throw new AppError(409, 'Upload no longer available');
      await media.update(id, { state: 'ready' });
      await users.update(userId, { avatarId: id });
      if (user.avatarId) await media.update({ id: user.avatarId, category: 'avatar' }, { state: 'deleting' });
      return user.avatarId;
    });
    // Only delete the previous object after committing the new reference.
    if (previous) await this.tryCleanup(previous);
    return { avatarId: id, avatarUrl: avatarPath(id) };
  }

  async removeAvatar(userId: string) {
    const previous = await AppDataSource.transaction(async manager => {
      const users = manager.getRepository(User);
      const user = await users.findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new AppError(401, 'Account no longer available');
      if (user.avatarId) {
        await users.update(userId, { avatarId: null });
        await manager.getRepository(MediaAsset).update({ id: user.avatarId, category: 'avatar' }, { state: 'deleting' });
      }
      return user.avatarId;
    });
    if (previous) await this.tryCleanup(previous);
    return { avatarId: null, avatarUrl: null };
  }

  async readAvatar(userId: string, id: string) {
    const owner = await AppDataSource.getRepository(User).findOneBy({ id: userId, avatarId: id });
    if (!owner) throw new AppError(404, 'Media not found');
    const asset = await AppDataSource.getRepository(MediaAsset).findOneBy({ id, category: 'avatar', state: 'ready' });
    if (!asset) throw new AppError(404, 'Media not found');
    try {
      return { asset, stream: await getStorageProvider(asset.provider).get(asset.storageKey) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') throw new AppError(404, 'Media not found');
      throw error;
    }
  }

  private async tryCleanup(id: string) {
    try { await this.cleanupOne(id); }
    catch (error) { logger.error('Deferred media cleanup: ' + id, error); }
  }

  async cleanupOne(id: string): Promise<boolean> {
    return AppDataSource.transaction(async manager => {
      const assets = manager.getRepository(MediaAsset);
      const asset = await assets.findOne({ where: { id, category: 'avatar' }, lock: { mode: 'pessimistic_write' } });
      if (!asset) return false;
      if (asset.state === 'staged' && Date.now() - asset.createdAt.getTime() < STAGING_TTL) return false;
      if (await manager.getRepository(User).existsBy({ avatarId: id })) return false;
      // The only ready avatars eligible for cleanup are unreferenced ones.
      // This also handles account deletion without deleting unrelated categories.
      await getStorageProvider(asset.provider).delete(asset.storageKey);
      await assets.delete(id);
      return true;
    });
  }

  async cleanupPending(): Promise<number> {
    const rows: { id: string }[] = await AppDataSource.query(`
      SELECT m."id" FROM "media_assets" m
      WHERE m."category" = 'avatar' AND (
        m."state" = 'deleting' OR
        (m."state" = 'staged' AND m."createdAt" < now() - interval '24 hours') OR
        (m."state" = 'ready' AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u."avatarId" = m."id"))
      ) ORDER BY m."createdAt" LIMIT 500
    `);
    let removed = 0;
    for (const row of rows) {
      if (await this.cleanupOne(row.id)) removed++;
    }
    return removed;
  }
}
