import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { AuditLog } from '@/audit/models/AuditLog';
import { Person } from '@/customers/models/Person';
import { getEffectivePermissions } from '@/roles/services/EffectivePermissionsService';
import { User } from '../models/User';
import { toPublicUser } from '../utils/public-user';
import { UpdateMyProfileDTO } from '../dtos/profile.dto';

export class MyProfileService {
  async get(userId: string) {
    const user = await AppDataSource.getRepository(User).findOne({
      where: { id: userId }, relations: { role: true, pharmacy: true, person: true },
    });
    if (!user) throw new AppError(401, 'Account no longer available');
    return {
      ...toPublicUser(user),
      pharmacyId: user.pharmacy?.id ?? null,
      permissions: await getEffectivePermissions(user.id),
      firstName: user.person?.name ?? null,
      lastName: user.person?.surname ?? null,
      dni: user.person?.identification == null ? null : String(user.person.identification),
      phone: user.person?.phone ?? null,
    };
  }

  async update(userId: string, data: UpdateMyProfileDTO) {
    try {
      await AppDataSource.transaction(async manager => {
        const users = manager.getRepository(User);
        const user = await users.createQueryBuilder('account')
          .leftJoinAndSelect('account.person', 'person')
          .leftJoinAndSelect('account.pharmacy', 'pharmacy')
          .where('account.id = :userId', { userId })
          .setLock('pessimistic_write', undefined, ['account']).getOne();
        if (!user) throw new AppError(401, 'Account no longer available');

        const changed: string[] = [];
        if (data.username !== undefined && data.username !== user.username) {
          if (await users.existsBy({ username: data.username })) {
            throw new AppError(409, 'Username is already taken', undefined, 'PROFILE_USERNAME_TAKEN');
          }
          user.username = data.username;
          changed.push('username');
        }

        if (data.firstName !== undefined || data.lastName !== undefined || data.dni !== undefined || data.phone !== undefined) {
          const people = manager.getRepository(Person);
          let person = user.person ? await people.findOne({
            where: { id: user.person.id }, lock: { mode: 'pessimistic_write' },
          }) : null;
          if (person) {
            // Legacy people may be shared with another user or another user's beneficiary.
            const [row] = await manager.query(`SELECT (
              EXISTS (SELECT 1 FROM "users" WHERE "idPerson" = $1 AND "id" <> $2) OR
              EXISTS (SELECT 1 FROM "customers" WHERE "idPerson" = $1 AND "idUser" IS DISTINCT FROM $2)
            ) AS shared`, [person.id, userId]);
            if (row.shared) throw new AppError(409, 'Shared personal record requires administrator review', undefined, 'PROFILE_SHARED_PERSON');
          }
          person = person ?? people.create();
          if (data.firstName !== undefined && person.name !== data.firstName) { person.name = data.firstName; changed.push('firstName'); }
          if (data.lastName !== undefined && person.surname !== data.lastName) { person.surname = data.lastName; changed.push('lastName'); }
          if (data.dni !== undefined) {
            const value = data.dni === null ? null : Number(data.dni);
            if ((person.identification ?? null) !== value) {
              Object.assign(person, { identification: value }); changed.push('dni');
            }
          }
          if (data.phone !== undefined && (person.phone ?? null) !== data.phone) { person.phone = data.phone; changed.push('phone'); }
          if (changed.some(field => field !== 'username')) {
            user.person = await people.save(person);
          }
        }
        if (changed.length) {
          await users.save(user);
          await manager.getRepository(AuditLog).save({
            action: 'MY_PROFILE_UPDATED', entityType: 'User', entityId: userId,
            userId, pharmacyId: user.pharmacy?.id ?? null,
            metadata: { changedFields: changed },
          });
        }
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new AppError(409, 'Username is already taken', undefined, 'PROFILE_USERNAME_TAKEN');
      }
      throw error;
    }
    return this.get(userId);
  }
}
