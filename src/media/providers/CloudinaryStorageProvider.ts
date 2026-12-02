import { createHash } from 'node:crypto';
import { StorageProvider, StoredObject } from '../interfaces/storage-provider.interface';
import { validateKey, validateObject, requiredEnv, checkResponse, responseStream } from './RemoteStorageUtils';

export interface CloudinaryOptions { cloudName: string; apiKey: string; apiSecret: string; }
export class CloudinaryStorageProvider implements StorageProvider {
  constructor(private readonly options: CloudinaryOptions, private readonly request: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date()) {
    if (!/^[a-zA-Z0-9_-]+$/.test(options.cloudName)) throw new Error('Invalid Cloudinary cloud name');
  }
  static fromEnv(): CloudinaryStorageProvider {
    return new CloudinaryStorageProvider({ cloudName: requiredEnv('CLOUDINARY_CLOUD_NAME'),
      apiKey: requiredEnv('CLOUDINARY_API_KEY'), apiSecret: requiredEnv('CLOUDINARY_API_SECRET') });
  }
  private sign(params: Record<string, string>): URLSearchParams {
    const timestamp = String(Math.floor(this.now().getTime() / 1000));
    const values: Record<string, string> = { ...params, timestamp };
    const payload = Object.keys(values).sort().map(key => key + '=' + values[key]).join('&');
    return new URLSearchParams({ ...values, api_key: this.options.apiKey,
      signature: createHash('sha256').update(payload + this.options.apiSecret).digest('hex') });
  }
  private url(action: string): string {
    return 'https://api.cloudinary.com/v1_1/' + this.options.cloudName + '/image/' + action;
  }
  private id(key: string): string { validateKey(key); return key.slice(0, -5); }
  async put(key: string, buffer: Buffer, contentType: string): Promise<StoredObject> {
    validateObject(key, buffer, contentType);
    const params = this.sign({ public_id: this.id(key), type: 'authenticated', overwrite: 'false' });
    const body = new FormData();
    params.forEach((value, name) => body.set(name, value));
    body.set('file', new Blob([new Uint8Array(buffer)], { type: contentType }), 'image.webp');
    const response = await this.request(this.url('upload'), { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(30000) });
    await checkResponse(response, 'Cloudinary');
    const result = await response.json() as { public_id?: string; bytes?: number; format?: string; type?: string; existing?: boolean };
    if (result.existing || result.public_id !== this.id(key) || result.bytes !== buffer.length || result.format !== 'webp' || result.type !== 'authenticated') throw new Error('Unexpected Cloudinary upload response');
    return { key, contentType, size: buffer.length };
  }
  private download(key: string): Promise<Response> {
    const params = this.sign({ public_id: this.id(key), format: 'webp', type: 'authenticated',
      expires_at: String(Math.floor(this.now().getTime() / 1000) + 60) });
    return this.request(this.url('download') + '?' + params.toString(), { redirect: 'error', signal: AbortSignal.timeout(30000) });
  }
  async get(key: string) {
    const response = await this.download(key); await checkResponse(response, 'Cloudinary'); return responseStream(response);
  }
  async delete(key: string): Promise<void> {
    const body = this.sign({ public_id: this.id(key), type: 'authenticated', invalidate: 'true' });
    const response = await this.request(this.url('destroy'), { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (response.status === 404) { await response.body?.cancel(); return; }
    await checkResponse(response, 'Cloudinary');
    const result = await response.json() as { result?: string };
    if (!['ok', 'not found'].includes(result.result ?? '')) throw new Error('Cloudinary deletion failed');
  }
  async exists(key: string): Promise<boolean> {
    const response = await this.download(key);
    if (response.status === 404) { await response.body?.cancel(); return false; }
    await checkResponse(response, 'Cloudinary'); await response.body?.cancel(); return true;
  }
}
