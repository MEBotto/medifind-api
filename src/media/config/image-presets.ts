export const IMAGE_PRESETS = {
  avatar: { width: 512, height: 512, quality: 85, maxBytes: 5 * 1024 * 1024, fit: 'cover' },
  product: { width: 800, height: 800, quality: 90, maxBytes: 10 * 1024 * 1024, fit: 'contain' },
  'pharmacy-logo': { width: 512, height: 512, quality: 85, maxBytes: 5 * 1024 * 1024, fit: 'contain' },
  'pharmacy-cover': { width: 1280, height: 720, quality: 85, maxBytes: 10 * 1024 * 1024, fit: 'cover' },
} as const;

export type ImageCategory = keyof typeof IMAGE_PRESETS;
