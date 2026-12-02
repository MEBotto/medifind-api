import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { IMAGE_PRESETS, ImageCategory } from '../config/image-presets';
import { AppError } from '@/middleware/error.middleware';

const MAX_PIXELS = 24_000_000;
const FORMATS = new Set(['jpeg', 'png', 'webp']);

export async function processImage(input: Buffer, category: ImageCategory) {
  const preset = IMAGE_PRESETS[category];
  if (!Buffer.isBuffer(input) || input.length === 0) {
    throw new AppError(400, 'Image is required', undefined, 'MEDIA_IMAGE_REQUIRED');
  }
  if (input.length > preset.maxBytes) {
    throw new AppError(413, 'Image exceeds the size limit', undefined, 'MEDIA_TOO_LARGE');
  }
  try {
    const jpeg = input.length >= 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff;
    const png = input.length >= 8 && input.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const webp = input.length >= 12 && input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP';
    if (!jpeg && !png && !webp) throw new Error('Unsupported signature');
    const image = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'warning' });
    const metadata = await image.metadata();
    if (!metadata.format || !FORMATS.has(metadata.format) || (metadata.pages ?? 1) > 1 ||
        !metadata.width || !metadata.height || metadata.width * metadata.height > MAX_PIXELS) {
      throw new Error('Unsupported or oversized image');
    }
    const { data, info } = await image.rotate().resize(preset.width, preset.height, {
      fit: preset.fit, background: { r: 255, g: 255, b: 255, alpha: 1 },
    }).webp({ quality: preset.quality }).toBuffer({ resolveWithObject: true });
    return { buffer: data, width: info.width, height: info.height,
      mimeType: 'image/webp', size: data.length,
      checksum: createHash('sha256').update(data).digest('hex') };
  } catch {
    throw new AppError(422, 'Invalid or unsupported image; use a static JPEG, PNG or WebP',
      undefined, 'MEDIA_INVALID_IMAGE');
  }
}
