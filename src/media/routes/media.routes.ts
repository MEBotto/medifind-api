import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { MediaService } from '../services/MediaService';

import { CatalogMediaService } from '../services/CatalogMediaService';

const router = Router();
const catalogMedia = new CatalogMediaService();
router.get('/public/:id', async (req, res, next) => {
  try {
    const parsed = z.uuid().safeParse(req.params.id);
    if (!parsed.success) throw new AppError(404, 'Media not found');
    const { asset, stream } = await catalogMedia.readPublic(parsed.data);
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('ETag', '"' + asset.checksum + '"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.fresh) { stream.destroy(); res.status(304).end(); return; }
    res.setHeader('Content-Length', asset.size);
    await pipeline(stream, res);
  } catch (error) {
    if (res.headersSent || res.destroyed) { res.destroy(); return; }
    next(error);
  }
});
const media = new MediaService();

router.get('/:id', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    const parsed = z.uuid().safeParse(req.params.id);
    if (!parsed.success) throw new AppError(404, 'Media not found');
    let result;
    try { result = await media.readAvatar(req.user.id, parsed.data); }
    catch (error) {
      if (!(error instanceof AppError) || error.statusCode !== 404) throw error;
      result = await catalogMedia.readPrivate(parsed.data, req.user);
    }
    const { asset, stream } = result;
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Content-Length', asset.size);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    await pipeline(stream, res);
  } catch (error) {
    if (res.headersSent || res.destroyed) { res.destroy(); return; }
    next(error);
  }
});

export default router;
