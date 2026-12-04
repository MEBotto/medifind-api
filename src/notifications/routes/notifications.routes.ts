import { Router, Response, NextFunction } from 'express';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import AppDataSource from '@/data-source';
import { Notification } from '../models/Notification';
import { publishNotificationRead } from '../realtime/notification-publisher';
import { subscribeNotifications } from '../realtime/notification-stream';

const router = Router();
router.use(authenticateJWT);

// Use fetch() with Authorization header and ReadableStream on the client.
router.get('/stream', (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const initial = { ...req.user };
    const reauthorize = () => new Promise<boolean>(resolve => {
      void authenticateJWT(req, res, error => {
        resolve(!error && req.user?.id === initial.id && req.user.role === initial.role &&
          req.user.pharmacyId === initial.pharmacyId);
      }).catch(() => resolve(false));
    });
    const unsubscribe = subscribeNotifications(initial.id, res, reauthorize);
    res.once('close', unsubscribe);
  } catch (error) { next(error); }
});

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    res.setHeader('Cache-Control', 'no-store');
    const unread = req.query.unread === 'true';
    if (req.query.unread !== undefined && req.query.unread !== 'true' && req.query.unread !== 'false')
      throw new AppError(400, 'Invalid unread filter');
    const repo = AppDataSource.getRepository(Notification);
    const query = repo.createQueryBuilder('notification')
      .where('notification.userId = :userId', { userId: req.user.id })
      .orderBy('notification.createdAt', 'DESC').take(100);
    if (unread) query.andWhere('notification.readAt IS NULL');
    const [data, total] = await query.getManyAndCount();
    res.json({ data, total });
  } catch (error) { next(error); }
});

// Update the complete unread inbox, not just the latest 100 rows.
router.patch('/read-all', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    const userId = req.user.id;
    const updated = await AppDataSource.transaction(async manager => {
      const result = await manager.getRepository(Notification).createQueryBuilder().update(Notification)
        .set({ readAt: () => 'now()' })
        .where('"userId" = :userId AND "readAt" IS NULL', { userId })
        .execute();
      const count = result.affected ?? 0;
      if (count > 0) await publishNotificationRead(manager, userId);
      return count;
    });
    res.json({ success: true, updated });
  } catch (error) { next(error); }
});

router.patch('/:id/read', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id))
      throw new AppError(400, 'Invalid notification id');
    const userId = req.user.id;
    const id = req.params.id;
    await AppDataSource.transaction(async manager => {
      const repo = manager.getRepository(Notification);
      const result = await repo.createQueryBuilder().update(Notification)
        .set({ readAt: () => 'now()' })
        .where('id = :id AND "userId" = :userId AND "readAt" IS NULL', { id, userId })
        .execute();
      if (result.affected) await publishNotificationRead(manager, userId);
      else if (!(await repo.existsBy({ id, userId }))) throw new AppError(404, 'Notification not found');
    });
    res.json({ success: true });
  } catch (error) { next(error); }
});
export default router;
