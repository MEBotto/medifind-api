import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { sendSuccess } from '@/utils/api.utils';
import { MySessionsService } from '../services/MySessionsService';

const router = Router();
const service = new MySessionsService();

function identity(req: AuthRequest) {
  if (!req.user) throw new AppError(401, 'Authentication required');
  if (!req.user.sessionId) throw new AppError(409, 'Refresh or sign in again to manage sessions', undefined, 'SESSION_UPGRADE_REQUIRED');
  return { userId: req.user.id, version: req.user.credentialVersion ?? 0, sessionId: req.user.sessionId };
}

router.get('/me/sessions', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    const { userId, sessionId } = identity(req);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await service.list(userId, sessionId));
  } catch (error) { next(error); }
});

router.delete('/me/sessions/others', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    const { userId, version, sessionId } = identity(req);
    await service.revokeOthers(userId, version, sessionId);
    res.setHeader('Cache-Control', 'no-store');
    res.status(204).end();
  } catch (error) { next(error); }
});

router.delete('/me/sessions/:id', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    const { userId, version, sessionId } = identity(req);
    const parsed = z.string().uuid().safeParse(req.params.id);
    if (!parsed.success) throw new AppError(400, 'Invalid session ID');
    await service.revoke(userId, version, sessionId, parsed.data);
    res.setHeader('Cache-Control', 'no-store');
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
