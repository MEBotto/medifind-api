import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { MediaService } from '../services/MediaService';

const router = Router();
const media = new MediaService();

router.get('/:id', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    const parsed = z.uuid().safeParse(req.params.id);
    if (!parsed.success) throw new AppError(404, 'Media not found');
    const { asset, stream } = await media.readAvatar(req.user.id, parsed.data);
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
