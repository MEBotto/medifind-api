import { mkdir, open, link, unlink, stat } from 'node:fs/promises';
import { resolve, dirname, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { StorageProvider, StoredObject } from '../interfaces/storage-provider.interface';

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

/** The root must be a private, application-owned persistent directory. */
export class LocalStorageProvider implements StorageProvider {
  private readonly root: string;

  constructor(root: string) {
    if (!root.trim()) throw new Error('Storage root is required');
    this.root = resolve(root);
  }

  private path(key: string): string {
    // No absolute paths, traversal, backslashes, encoded separators or device names.
    if (!/^[a-z][a-z0-9-]{0,31}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/.test(key)) {
      throw new Error('Invalid storage key');
    }
    const target = resolve(this.root, key);
    if (!target.startsWith(this.root + sep)) throw new Error('Invalid storage path');
    return target;
  }

  async put(key: string, buffer: Buffer, contentType: string): Promise<StoredObject> {
    if (contentType !== 'image/webp' || !buffer.length) throw new Error('Invalid storage object');
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const temp = target + '.' + randomUUID() + '.tmp';
    const handle = await open(temp, 'wx', 0o600);
    try {
      try {
        await handle.writeFile(buffer);
        await handle.sync();
      } finally {
        await handle.close();
      }
      // Publish atomically without overwriting an existing object.
      await link(temp, target);
    } finally {
      await unlink(temp);
    }
    return { key, contentType, size: buffer.length };
  }

  async get(key: string): Promise<Readable> {
    const handle = await open(this.path(key), 'r');
    return handle.createReadStream();
  }

  async delete(key: string): Promise<void> {
    try { await unlink(this.path(key)); }
    catch (error) { if (!isMissing(error)) throw error; }
  }

  async exists(key: string): Promise<boolean> {
    try { return (await stat(this.path(key))).isFile(); }
    catch (error) { if (isMissing(error)) return false; throw error; }
  }
}
