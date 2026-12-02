import express, { Router, Request, Response, NextFunction } from 'express';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { sendSuccess } from '@/utils/api.utils';
import { IMAGE_PRESETS } from '../config/image-presets';
import { MediaService } from '../services/MediaService';

const router = Router();
const media = new MediaService();
const types = ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'];
const parse = express.raw({ type: types, limit: IMAGE_PRESETS.avatar.maxBytes, inflate: false });
function imageBody(req: Request, res: Response, next: NextFunction) {
  if (!req.is(types)) { next(new AppError(415, 'Unsupported image content type')); return; }
  parse(req, res, (error?: { status?: number }) => {
    if (error) {
      next(new AppError(error.status === 413 ? 413 : 400,
        error.status === 413 ? 'Image exceeds the size limit' : 'Invalid image request'));
      return;
    }
    next();
  });
}

router.put('/me/avatar', authenticateJWT, imageBody, async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await media.replaceAvatar(req.user.id, req.body));
  } catch (error) { next(error); }
});

router.delete('/me/avatar', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await media.removeAvatar(req.user.id));
  } catch (error) { next(error); }
});

export default router;
