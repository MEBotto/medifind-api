import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import AppDataSource from '@/data-source';
import { User } from '../models/User';
import { toPublicUser } from '../utils/public-user';
import { sendSuccess } from '@/utils/api.utils';
import { getEffectivePermissions } from '@/roles/services/EffectivePermissionsService';
import { Router } from 'express';
import AuthController from '../controllers/AuthController';
import UsersRepository from '../repositories/UsersRepository';
import UsersService from '../services/UsersService';
import { validate } from '@/middleware/validation.middleware';
import { CreateUserSchema } from '../dtos/user.dto';
import { LoginSchema } from '../dtos/auth.dto';

const router = Router();
const usersRepository = new UsersRepository();
const usersService = new UsersService(usersRepository);
const authController = new AuthController(usersService);

router.post('/register', validate(CreateUserSchema), authController.register);
router.post('/login', validate(LoginSchema), authController.login);

router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

router.get('/me', authenticateJWT, async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required');
    const user = await AppDataSource.getRepository(User).findOne({
      where: { id: req.user.id }, relations: { role: true, pharmacy: true },
    });
    if (!user) throw new AppError(401, 'Account no longer available');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, { ...toPublicUser(user), pharmacyId: user.pharmacy?.id ?? null,
      permissions: await getEffectivePermissions(user.id) });
  } catch (error) { next(error); }
});

export default router;
