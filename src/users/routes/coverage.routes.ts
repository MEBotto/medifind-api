import { Router } from 'express';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { validate } from '@/middleware/validation.middleware';
import { sendSuccess } from '@/utils/api.utils';
import { MyCoverageService } from '../services/MyCoverageService';
import { UpdateMyCoverageSchema } from '../dtos/coverage.dto';

const router = Router();
const service = new MyCoverageService();

router.get('/me/coverage/options', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    if (req.user?.role !== 'CUSTOMER') throw new AppError(403, 'Only customers can manage coverage');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await service.options());
  } catch (error) { next(error); }
});

router.get('/me/coverage', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await service.get(req.user.id));
  } catch (error) { next(error); }
});

router.put('/me/coverage', authenticateJWT, validate(UpdateMyCoverageSchema), async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await service.set(req.user.id, req.body));
  } catch (error) { next(error); }
});

router.delete('/me/coverage', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await service.set(req.user.id, null));
  } catch (error) { next(error); }
});

export default router;
