import { z } from 'zod';
import AppDataSource from '@/data-source';
import { Role } from '../models/Role';
import { Permission } from '../models/Permission';
import { RolePermission } from '../models/RolePermission';
import { In } from 'typeorm';
import { AppError } from '@/middleware/error.middleware';
import { sendSuccess } from '@/utils/api.utils';
import { Router } from 'express';
import RolesController from '../controllers/RolesController';
import RolesRepository from '../repositories/RolesRepository';
import RolesService from '../services/RolesService';
import { validate } from '@/middleware/validation.middleware';
import { authenticateJWT, requireRole } from '@/middleware/auth.middleware';
import { CreateRoleSchema, UpdateRoleSchema } from '../dtos/role.dto';

const router = Router();

const repository = new RolesRepository();
const service = new RolesService(repository);
const controller = new RolesController(service);

// Role administration is restricted to platform administrators.
router.use(authenticateJWT, requireRole('ADMIN'));

router.post('/', validate(CreateRoleSchema), controller.create);
router.get('/', controller.getAll);
router.get('/:id/permissions', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, 'Invalid role ID');
    const role = await AppDataSource.getRepository(Role).findOneBy({ id: id.data });
    if (!role) throw new AppError(404, 'Role not found');
    const assignments = await AppDataSource.getRepository(RolePermission).find({
      where: { role: { id: role.id } }, relations: { permission: true },
    });
    sendSuccess(res, assignments.map(item => item.permission));
  } catch (error) { next(error); }
});
router.put('/:id/permissions', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    const body = z.object({ permissionIds: z.array(z.string().uuid()).max(500) }).strict().safeParse(req.body);
    if (!id.success || !body.success) throw new AppError(400, 'Invalid role permissions');
    const ids = [...new Set(body.data.permissionIds)];
    const permissions = await AppDataSource.transaction(async manager => {
      const role = await manager.getRepository(Role).findOne({
        where: { id: id.data }, lock: { mode: 'pessimistic_write' },
      });
      if (!role) throw new AppError(404, 'Role not found');
      if (role.code === 'ADMIN') throw new AppError(403, 'Administrator permissions are protected');
      const permissions = ids.length ? await manager.getRepository(Permission).findBy({ id: In(ids) }) : [];
      if (permissions.length !== ids.length) throw new AppError(400, 'Unknown permission');
      const repo = manager.getRepository(RolePermission);
      await repo.delete({ role: { id: role.id } });
      if (permissions.length) await repo.save(permissions.map(permission => repo.create({ role, permission })));
      return permissions;
    });
    sendSuccess(res, permissions);
  } catch (error) { next(error); }
});
router.get('/:id', controller.getById);
router.put('/:id', validate(UpdateRoleSchema), controller.update);
router.delete('/:id', controller.delete);

export default router;
