import { z } from 'zod';
import sessionsRoutes from './sessions.routes';
import passwordRoutes from './password.routes';
import profileRoutes from './profile.routes';
import avatarRoutes from '@/media/routes/avatar.routes';
import AppDataSource from '@/data-source';
import { User } from '../models/User';
import { toAdminUser } from '../utils/admin-user';
import { AdminUsersService } from '../services/AdminUsersService';
import type { AuthRequest } from '@/middleware/auth.middleware';
import { sendSuccess } from '@/utils/api.utils';
import { AppError } from '@/middleware/error.middleware';
import { Router } from 'express';
import UsersController from '../controllers/UsersController';
import UsersRepository from '../repositories/UsersRepository';
import UsersService from '../services/UsersService';
import { validate } from '@/middleware/validation.middleware';
import { authenticateJWT, requireRole } from '@/middleware/auth.middleware';
import { UpdateUserSchema } from '../dtos/user.dto';
import { AdminCreateUserSchema, AdminAccessSchema, AdminResetPasswordSchema } from '../dtos/admin-user.dto';
import { createAdminUser } from '../controllers/AdminUsersController';

const router = Router();
const adminUsers = new AdminUsersService();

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
      active: z.enum(['true', 'false']).optional(),
      pharmacyId: z.string().uuid().optional(),
    }).strict().safeParse(req.query);
    if (!parsed.success) throw new AppError(400, 'Invalid user filters');
    const { page, limit, search, role, active, pharmacyId } = parsed.data;
    const query = AppDataSource.getRepository(User).createQueryBuilder('account')
      .leftJoinAndSelect('account.role', 'role')
      .leftJoinAndSelect('account.pharmacy', 'pharmacy')
      .leftJoinAndSelect('account.person', 'person')
      .select(['account.id', 'account.username', 'account.email', 'account.active', 'account.avatarId', 'role.id', 'role.code', 'pharmacy.id', 'pharmacy.name', 'person.id', 'person.name', 'person.surname']);
    if (search) query.andWhere(`(strpos(lower(account.username), lower(:search)) > 0 OR strpos(lower(account.email), lower(:search)) > 0 OR strpos(lower(concat_ws(' ', person.name, person.surname)), lower(:search)) > 0)`, { search });
    if (role) query.andWhere('role.code = :role', { role });
    if (active !== undefined) query.andWhere('account.active = :active', { active: active === 'true' });
    if (pharmacyId) query.andWhere('pharmacy.id = :pharmacyId', { pharmacyId });
    res.setHeader('Cache-Control', 'no-store');
    const [users, total] = await query.orderBy('account.username', 'ASC').addOrderBy('account.id', 'ASC')
      .skip((page - 1) * limit).take(limit).getManyAndCount();
    sendSuccess(res, { data: users.map(toAdminUser),
      total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (error) { next(error); }
});
router.patch('/:id/access', validate(AdminAccessSchema), async (req: AuthRequest, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, 'Invalid user ID');
    sendSuccess(res, toAdminUser(await adminUsers.updateAccess(id.data, req.body, req.user!.id)));
  } catch (error) { next(error); }
});
router.put('/:id/password', validate(AdminResetPasswordSchema), async (req: AuthRequest, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, 'Invalid user ID');
    await adminUsers.resetPassword(id.data, req.body.password, req.user!.id);
    sendSuccess(res, null);
  } catch (error) { next(error); }
});
router.get('/:id', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, 'Invalid user ID');
    const user = await AppDataSource.getRepository(User).findOne({ where: { id: id.data }, relations: { role: true, pharmacy: true, person: true } });
    if (!user) throw new AppError(404, 'User not found');
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, toAdminUser(user));
  } catch (error) { next(error); }
});
router.put('/:id', validate(UpdateUserSchema), usersController.updateUser);
// Legacy DELETE now deactivates the account instead of removing its history.
router.delete('/:id', async (req: AuthRequest, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, 'Invalid user ID');
    await adminUsers.updateAccess(id.data, { active: false }, req.user!.id);
    sendSuccess(res, null);
  } catch (error) { next(error); }
});

export default router;
