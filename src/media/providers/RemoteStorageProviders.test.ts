import { S3StorageProvider } from './S3StorageProvider';
import { CloudinaryStorageProvider } from './CloudinaryStorageProvider';
const key = 'avatar/12345678-1234-1234-1234-123456789abc.webp';
const now = () => new Date('2026-01-01T00:00:00Z');
describe('remote storage contracts (mock HTTP)', () => {
  it('signs S3 requests, preserves bytes and handles missing objects', async () => {
    const request = jest.fn()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2])))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const storage = new S3StorageProvider({ bucket: 'medifind-media', region: 'auto',
      endpoint: 'https://example.r2.cloudflarestorage.com', accessKeyId: 'key', secretAccessKey: 'secret' }, request, now);
    await expect(storage.put(key, Buffer.from([1, 2]), 'image/webp')).resolves.toMatchObject({ size: 2 });
    expect(String(request.mock.calls[0][0])).toContain('/medifind-media/' + key);
    expect(request.mock.calls[0][1].headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=key\/20260101\/auto\/s3\/aws4_request/);
    expect(request.mock.calls[0][1].headers['if-none-match']).toBe('*');
    const stream = await storage.get(key); const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks)).toEqual(Buffer.from([1, 2]));
    await expect(storage.exists(key)).resolves.toBe(false);
    await expect(storage.delete(key)).resolves.toBeUndefined();
    await expect(storage.get('../bad')).rejects.toThrow('Invalid storage key');
  });
  it('uses authenticated Cloudinary assets and signs server-side downloads', async () => {
    const request = jest.fn().mockResolvedValueOnce(Response.json({ public_id: key.slice(0, -5), bytes: 2, format: 'webp', type: 'authenticated' }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2])))
      .mockResolvedValueOnce(Response.json({ result: 'not found' }));
    const storage = new CloudinaryStorageProvider({ cloudName: 'demo', apiKey: 'key', apiSecret: 'secret' }, request, now);
    await storage.put(key, Buffer.from([1, 2]), 'image/webp');
    const body = request.mock.calls[0][1].body as FormData;
    expect(body.get('type')).toBe('authenticated'); expect(body.get('overwrite')).toBe('false');
    expect(body.get('signature')).toMatch(/^[a-f0-9]{64}$/);
    const stream = await storage.get(key); stream.destroy();
    expect(String(request.mock.calls[1][0])).toContain('/image/download?');
    expect(String(request.mock.calls[1][0])).not.toContain('secret');
    await expect(storage.delete(key)).resolves.toBeUndefined();
  });
});
