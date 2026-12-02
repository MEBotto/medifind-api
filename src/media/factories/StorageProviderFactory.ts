import { StorageProvider } from '../interfaces/storage-provider.interface';
import { LocalStorageProvider } from '../providers/LocalStorageProvider';

type ProviderFactory = () => StorageProvider;

/** Register additional providers here without changing callers or stored keys. */
export class StorageProviderRegistry {
  private readonly factories = new Map<string, ProviderFactory>();

  register(name: string, factory: ProviderFactory): void {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(name) || this.factories.has(name)) {
      throw new Error('Invalid or duplicate storage provider');
    }
    this.factories.set(name, factory);
  }

  get(name: string): StorageProvider {
    const factory = this.factories.get(name);
    if (!factory) throw new Error('Unsupported storage provider: ' + name);
    return factory();
  }
}

export const storageProviders = new StorageProviderRegistry();
storageProviders.register('local', () => new LocalStorageProvider(process.env.STORAGE_LOCAL_PATH ?? './uploads'));

export function getStorageProvider(name = process.env.STORAGE_PROVIDER ?? 'local'): StorageProvider {
  return storageProviders.get(name);
}
