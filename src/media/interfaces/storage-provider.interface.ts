import { Readable } from 'node:stream';

export interface StoredObject {
  key: string;
  contentType: string;
  size: number;
}

export interface StorageProvider {
  put(key: string, buffer: Buffer, contentType: string): Promise<StoredObject>;
  get(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}
