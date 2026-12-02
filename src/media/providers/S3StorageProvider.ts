import { createHash, createHmac } from 'node:crypto';
import { StorageProvider, StoredObject } from '../interfaces/storage-provider.interface';
import { validateKey, validateObject, requiredEnv, checkResponse, responseStream } from './RemoteStorageUtils';

export interface S3Options {
  bucket: string; region: string; accessKeyId: string; secretAccessKey: string;
  endpoint?: string; sessionToken?: string; forcePathStyle?: boolean;
}
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();

export class S3StorageProvider implements StorageProvider {
  constructor(private readonly options: S3Options, private readonly request: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date()) {
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(options.bucket) ||
        !/^[a-z0-9-]+$/.test(options.region)) throw new Error('Invalid S3 bucket or region');
    if (options.endpoint) {
      const url = new URL(options.endpoint);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Invalid S3 endpoint');
      if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('S3 requires HTTPS except on loopback');
    }
  }
  static fromEnv(prefix = 'S3'): S3StorageProvider {
    return new S3StorageProvider({
      bucket: requiredEnv(prefix + '_BUCKET'), region: process.env[prefix + '_REGION'] || (prefix === 'R2' ? 'auto' : requiredEnv(prefix + '_REGION')),
      accessKeyId: requiredEnv(prefix + '_ACCESS_KEY_ID'), secretAccessKey: requiredEnv(prefix + '_SECRET_ACCESS_KEY'),
      endpoint: prefix === 'S3' ? process.env.S3_ENDPOINT || undefined : requiredEnv(prefix + '_ENDPOINT'), sessionToken: process.env[prefix + '_SESSION_TOKEN'] || undefined,
      forcePathStyle: process.env[prefix + '_FORCE_PATH_STYLE'] === undefined ? undefined : process.env[prefix + '_FORCE_PATH_STYLE'] === 'true',
    });
  }
  private async send(method: string, key: string, buffer?: Buffer, contentType?: string): Promise<Response> {
    validateKey(key);
    const o = this.options;
    const url = new URL(o.endpoint ?? 'https://s3.' + o.region + '.amazonaws.com');
    const pathStyle = o.forcePathStyle ?? (!!o.endpoint || o.bucket.includes('.'));
    if (!pathStyle) url.hostname = o.bucket + '.' + url.hostname;
    url.pathname = '/' + (pathStyle ? o.bucket + '/' : '') + key;
    const date = this.now().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const day = date.slice(0, 8);
    const hash = sha(buffer ?? '');
    const headers: Record<string, string> = { host: url.host, 'x-amz-content-sha256': hash, 'x-amz-date': date };
    if (o.sessionToken) headers['x-amz-security-token'] = o.sessionToken;
    if (contentType) { headers['content-type'] = contentType; headers['if-none-match'] = '*'; }
    const names = Object.keys(headers).sort();
    const canonical = [method, url.pathname, '', names.map(name => name + ':' + headers[name] + '\n').join(''), names.join(';'), hash].join('\n');
    const scope = day + '/' + o.region + '/s3/aws4_request';
    const signingKey = hmac(hmac(hmac(hmac('AWS4' + o.secretAccessKey, day), o.region), 's3'), 'aws4_request');
    const signature = hmac(signingKey, ['AWS4-HMAC-SHA256', date, scope, sha(canonical)].join('\n')).toString('hex');
    headers.authorization = 'AWS4-HMAC-SHA256 Credential=' + o.accessKeyId + '/' + scope + ', SignedHeaders=' + names.join(';') + ', Signature=' + signature;
    return this.request(url, { method, headers, body: buffer ? new Uint8Array(buffer) : undefined, redirect: 'error', signal: AbortSignal.timeout(30000) });
  }
  async put(key: string, buffer: Buffer, contentType: string): Promise<StoredObject> {
    validateObject(key, buffer, contentType);
    const response = await this.send('PUT', key, buffer, contentType);
    await checkResponse(response, 'S3'); await response.body?.cancel();
    return { key, contentType, size: buffer.length };
  }
  async get(key: string) {
    const response = await this.send('GET', key); await checkResponse(response, 'S3'); return responseStream(response);
  }
  async delete(key: string): Promise<void> {
    const response = await this.send('DELETE', key);
    if (response.status !== 404) await checkResponse(response, 'S3');
    await response.body?.cancel();
  }
  async exists(key: string): Promise<boolean> {
    const response = await this.send('HEAD', key);
    if (response.status === 404) { await response.body?.cancel(); return false; }
    await checkResponse(response, 'S3'); await response.body?.cancel(); return true;
  }
}
