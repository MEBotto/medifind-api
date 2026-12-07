import bcrypt from 'bcrypt';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { User } from '@/users/models/User';
import { Role } from '@/roles/models/Role';
import { Pharmacy } from '@/pharmacies/models/Pharmacy';
import { Person } from '@/customers/models/Person';
import { AuditLog } from '@/audit/models/AuditLog';
import { RefreshSession } from '../models/RefreshSession';
import { AdminCreateUserDTO, AdminAccessDTO } from '../dtos/admin-user.dto';
import type { EntityManager } from 'typeorm';

async function authorize(manager: EntityManager, actorId: string) {
  // Serialize privileged account changes and recheck the actor after acquiring the lock.
  await manager.query("SELECT pg_advisory_xact_lock(hashtextextended('medifind-admin-accounts', 0))");
  const actor = await manager.getRepository(User).findOne({ where: { id: actorId }, relations: { role: true } });
  if (!actor?.active || actor.role?.code !== 'ADMIN') throw new AppError(403, 'Administrator access required');
}
async function lockedUser(manager: EntityManager, id: string) {
  const user = await manager.getRepository(User).createQueryBuilder('account')
    .leftJoinAndSelect('account.role', 'role').leftJoinAndSelect('account.pharmacy', 'pharmacy')
    .leftJoinAndSelect('account.person', 'person').where('account.id = :id', { id })
    .setLock('pessimistic_write', undefined, ['account']).getOne();
  if (!user) throw new AppError(404, 'User not found');
  return user;
}
const snapshot = (user: User) => ({ active: user.active, roleCode: user.role?.code ?? null, pharmacyId: user.pharmacy?.id ?? null });
async function revoke(manager: EntityManager, user: User) {
  user.credentialVersion += 1;
  await manager.getRepository(RefreshSession).update({ userId: user.id }, { revokedAt: new Date() });
}

export class AdminUsersService {
  async create(data: AdminCreateUserDTO, actorId: string): Promise<User> {
    const password = await bcrypt.hash(data.password, 12);
    try {
      return await AppDataSource.transaction(async manager => {
        await authorize(manager, actorId);
        const users = manager.getRepository(User);
        if (await users.findOne({ where: [{ email: data.email }, { username: data.username }] })) {
          throw new AppError(409, 'Email or username already registered');
        }
        const role = await manager.getRepository(Role).findOneBy({ code: data.roleCode });
        if (!role) throw new AppError(400, 'Invalid role');
        const pharmacy = data.pharmacyId
          ? await manager.getRepository(Pharmacy).findOneBy({ id: data.pharmacyId }) : null;
        if (data.pharmacyId && !pharmacy) throw new AppError(404, 'Pharmacy not found');
        const person = await manager.getRepository(Person).save({ name: data.firstName, surname: data.lastName });
        const user = await users.save(users.create({ username: data.username, email: data.email, password, role, pharmacy, person, active: true }));
        await manager.getRepository(AuditLog).save({
          action: 'USER_CREATED', entityType: 'User', entityId: user.id,
          userId: actorId, pharmacyId: pharmacy?.id ?? null, metadata: { roleCode: role.code },
        });
        return user;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new AppError(409, 'Email or username already registered');
      throw error;
    }
  }
  async updateAccess(id: string, data: AdminAccessDTO, actorId: string): Promise<User> {
    return AppDataSource.transaction(async manager => {
      await authorize(manager, actorId);
      const user = await lockedUser(manager, id);
      const before = snapshot(user);
      const roleCode = data.roleCode ?? before.roleCode;
      const active = data.active ?? before.active;
      const pharmacyId = data.pharmacyId !== undefined ? data.pharmacyId : before.pharmacyId;
      // Customers keep their customer identity and order history. Staff roles may be reassigned.
      if (roleCode !== before.roleCode && (!['ADMIN', 'PHARMACIST'].includes(before.roleCode ?? '') ||
          !['ADMIN', 'PHARMACIST'].includes(roleCode ?? ''))) throw new AppError(400, 'Customer role changes are not supported');
      if (roleCode === 'PHARMACIST' && !pharmacyId) throw new AppError(400, 'A pharmacist must have a pharmacy');
      if (roleCode !== 'PHARMACIST' && pharmacyId) throw new AppError(400, 'Only pharmacists can be assigned a pharmacy');
      const after = { active, roleCode, pharmacyId };
      if (JSON.stringify(before) === JSON.stringify(after)) return user;
      if (actorId === id) throw new AppError(403, 'Cannot change your own access');
      if (before.roleCode === 'ADMIN' && before.active && (!active || roleCode !== 'ADMIN')) {
        const count = await manager.getRepository(User).countBy({ active: true, role: { code: 'ADMIN' } });
        if (count <= 1) throw new AppError(409, 'At least one active administrator is required');
      }
      if (roleCode !== before.roleCode) {
        const role = await manager.getRepository(Role).findOneBy({ code: roleCode! });
        if (!role) throw new AppError(400, 'Invalid role');
        user.role = role;
      }
      if (pharmacyId !== before.pharmacyId) {
        const pharmacy = pharmacyId ? await manager.getRepository(Pharmacy).findOneBy({ id: pharmacyId }) : null;
        if (pharmacyId && !pharmacy) throw new AppError(404, 'Pharmacy not found');
        user.pharmacy = pharmacy;
      }
      user.active = active;
      await revoke(manager, user);
      await manager.getRepository(User).save(user);
      await manager.getRepository(AuditLog).save({
        action: 'USER_ACCESS_UPDATED', entityType: 'User', entityId: id, userId: actorId,
        pharmacyId, oldValues: before, newValues: after,
      });
      return user;
    });
  }
  async resetPassword(id: string, password: string, actorId: string): Promise<void> {
    const hashed = await bcrypt.hash(password, 12);
    await AppDataSource.transaction(async manager => {
      await authorize(manager, actorId);
      if (id === actorId) throw new AppError(403, 'Use your own password change flow');
      const user = await lockedUser(manager, id);
      user.password = hashed;
      await revoke(manager, user);
      await manager.getRepository(User).save(user);
      await manager.getRepository(AuditLog).save({
        action: 'USER_PASSWORD_RESET', entityType: 'User', entityId: id,
        userId: actorId, pharmacyId: user.pharmacy?.id ?? null,
      });
    });
  }
}
