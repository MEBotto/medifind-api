import { Readable } from 'node:stream';

export function validateKey(key: string): void {
  if (!/^[a-z][a-z0-9-]{0,31}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/.test(key)) throw new Error('Invalid storage key');
}
export function validateObject(key: string, buffer: Buffer, contentType: string): void {
  validateKey(key);
  if (contentType !== 'image/webp' || !buffer.length) throw new Error('Invalid storage object');
}
export function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error('Missing storage configuration: ' + name);
  return value;
}
export async function checkResponse(response: Response, provider: string): Promise<void> {
  if (response.ok) return;
  await response.body?.cancel();
  if (response.status === 404) throw Object.assign(new Error('Storage object not found'), { code: 'ENOENT' });
  throw new Error(provider + ' storage request failed: HTTP ' + response.status);
}
export function responseStream(response: Response): Readable {
  if (!response.body) throw new Error('Storage response has no body');
  return Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
}
