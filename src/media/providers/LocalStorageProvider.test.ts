import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { LocalStorageProvider } from './LocalStorageProvider';
import { StorageProviderRegistry } from '../factories/StorageProviderFactory';

describe('LocalStorageProvider', () => {
  let root: string;
  let provider: LocalStorageProvider;
  const key = 'avatar/' + randomUUID() + '.webp';
  const bytes = Buffer.from('storage contract fixture');

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'medifind-media-'));
    provider = new LocalStorageProvider(root);
  });

  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it('stores and streams bytes across provider instances and deletes idempotently', async () => {
    expect(await provider.exists(key)).toBe(false);
    expect(await provider.put(key, bytes, 'image/webp')).toEqual({
      key, size: bytes.length, contentType: 'image/webp',
    });
    const reopened = new LocalStorageProvider(root);
    const stream = await reopened.get(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks)).toEqual(bytes);
    await reopened.delete(key);
    await reopened.delete(key);
    expect(await provider.exists(key)).toBe(false);
  });

  it('rejects unsafe keys and unsupported media types', async () => {
    for (const invalid of ['../secret', '/etc/passwd', 'avatar/../../secret', 'avatar\\file.webp']) {
      await expect(provider.get(invalid)).rejects.toThrow('Invalid storage key');
      await expect(provider.delete(invalid)).rejects.toThrow('Invalid storage key');
    }
    await expect(provider.put(key, bytes, 'image/svg+xml')).rejects.toThrow();
  });

  it('does not overwrite an existing object', async () => {
    await provider.put(key, bytes, 'image/webp');
    await expect(provider.put(key, Buffer.from('other'), 'image/webp')).rejects.toThrow();
    const stream = await provider.get(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks)).toEqual(bytes);
  });

  it('resolves registered providers and fails closed for unknown providers', () => {
    const registry = new StorageProviderRegistry();
    registry.register('local', () => provider);
    expect(registry.get('local')).toBe(provider);
    expect(() => registry.get('s3')).toThrow('Unsupported storage provider');
    expect(() => registry.register('local', () => provider)).toThrow();
  });
});
