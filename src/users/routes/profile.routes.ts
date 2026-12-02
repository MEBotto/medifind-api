import { Router } from 'express';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { validate } from '@/middleware/validation.middleware';
import { sendSuccess } from '@/utils/api.utils';
import { UpdateMyProfileSchema } from '../dtos/profile.dto';
import { MyProfileService } from '../services/MyProfileService';

const router = Router();
const service = new MyProfileService();

router.patch('/me', authenticateJWT, validate(UpdateMyProfileSchema), async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await service.update(req.user.id, req.body));
  } catch (error) { next(error); }
});

export default router;
