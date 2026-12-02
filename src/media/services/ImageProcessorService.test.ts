import sharp from 'sharp';
import { processImage } from './ImageProcessorService';

describe('ImageProcessorService', () => {
  const image = () => sharp({ create: { width: 120, height: 60, channels: 3, background: 'red' } }).png().toBuffer();

  it('normalizes avatars to a 512px square WebP', async () => {
    const result = await processImage(await image(), 'avatar');
    expect(result).toMatchObject({ width: 512, height: 512, mimeType: 'image/webp' });
    expect(result.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(await sharp(result.buffer).metadata()).toMatchObject({ width: 512, height: 512, format: 'webp' });
    expect(result.size).toBe(result.buffer.length);
  });

  it('normalizes products without cropping', async () => {
    const result = await processImage(await image(), 'product');
    expect(result).toMatchObject({ width: 800, height: 800 });
    const { data } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(230);
    expect(data[1]).toBeGreaterThan(230);
    expect(data[2]).toBeGreaterThan(230);
  });

  it('rejects corrupt files, SVG and oversized inputs', async () => {
    await expect(processImage(Buffer.from('not an image'), 'avatar')).rejects.toMatchObject({ statusCode: 422 });
    await expect(processImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'), 'avatar')).rejects.toMatchObject({ statusCode: 422 });
    await expect(processImage(Buffer.alloc(5 * 1024 * 1024 + 1), 'avatar')).rejects.toMatchObject({ statusCode: 413 });
  });
});
