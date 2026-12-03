import { Router } from 'express';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { validate } from '@/middleware/validation.middleware';
import { ChangePasswordSchema } from '../dtos/password.dto';
import { MyPasswordService } from '../services/MyPasswordService';

const router = Router();
const service = new MyPasswordService();

router.patch('/me/password', authenticateJWT, validate(ChangePasswordSchema), async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    await service.change(req.user.id, req.user.credentialVersion ?? 0, req.body);
    res.setHeader('Cache-Control', 'no-store');
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
