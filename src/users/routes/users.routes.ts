import { z } from 'zod';
import sessionsRoutes from './sessions.routes';
import passwordRoutes from './password.routes';
import profileRoutes from './profile.routes';
import avatarRoutes from '@/media/routes/avatar.routes';
import AppDataSource from '@/data-source';
import { User } from '../models/User';
import { toPublicUser } from '../utils/public-user';
import { sendSuccess } from '@/utils/api.utils';
import { AppError } from '@/middleware/error.middleware';
import { Router } from 'express';
import UsersController from '../controllers/UsersController';
import UsersRepository from '../repositories/UsersRepository';
import UsersService from '../services/UsersService';
import { validate } from '@/middleware/validation.middleware';
import { authenticateJWT, requireRole } from '@/middleware/auth.middleware';
import { UpdateUserSchema } from '../dtos/user.dto';
import { AdminCreateUserSchema } from '../dtos/admin-user.dto';
import { createAdminUser } from '../controllers/AdminUsersController';

const router = Router();

// Inicializar dependencias
const usersRepository = new UsersRepository();
const usersService = new UsersService(usersRepository);
const usersController = new UsersController(usersService);

router.use(avatarRoutes);
router.use(profileRoutes);
router.use(passwordRoutes);
router.use(sessionsRoutes);

// Las operaciones administrativas sobre usuarios requieren autenticación y rol Admin.
// El perfil propio se gestiona exclusivamente mediante /me.
router.use(authenticateJWT, requireRole('ADMIN'));

router.post('/', validate(AdminCreateUserSchema), createAdminUser);
router.get('/', async (req, res, next) => {
  try {
    const parsed = z.object({
      page: z.coerce.number().int().min(1).max(10000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(150).optional(),
      role: z.string().trim().max(50).optional(),
    }).strict().safeParse(req.query);
    if (!parsed.success) throw new AppError(400, 'Invalid user filters');
    const { page, limit, search, role } = parsed.data;
    const query = AppDataSource.getRepository(User).createQueryBuilder('account')
      .leftJoinAndSelect('account.role', 'role')
      .leftJoinAndSelect('account.pharmacy', 'pharmacy')
      .select(['account.id', 'account.username', 'account.email', 'account.avatarId', 'role.id', 'role.code', 'pharmacy.id']);
    if (search) query.andWhere('(strpos(lower(account.username), lower(:search)) > 0 OR strpos(lower(account.email), lower(:search)) > 0)', { search });
    if (role) query.andWhere('role.code = :role', { role });
    const [users, total] = await query.orderBy('account.username', 'ASC').addOrderBy('account.id', 'ASC')
      .skip((page - 1) * limit).take(limit).getManyAndCount();
    sendSuccess(res, { data: users.map(user => ({ ...toPublicUser(user), pharmacyId: user.pharmacy?.id ?? null })),
      total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (error) { next(error); }
});
router.get('/:id', usersController.getUserById);
router.put('/:id', validate(UpdateUserSchema), usersController.updateUser);
router.delete('/:id', usersController.deleteUser);

export default router;
