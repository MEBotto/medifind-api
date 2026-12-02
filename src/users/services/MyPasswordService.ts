import bcrypt from 'bcrypt';
import { MoreThan } from 'typeorm';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { AuditLog } from '@/audit/models/AuditLog';
import { User } from '../models/User';
import { RefreshSession } from '../models/RefreshSession';
import { ChangePasswordDTO } from '../dtos/password.dto';

export class MyPasswordService {
  async change(userId: string, expectedVersion: number, input: ChangePasswordDTO): Promise<void> {
    const result = await AppDataSource.transaction(async manager => {
      const users = manager.getRepository(User);
      const user = await users.findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
      if (!user || user.credentialVersion !== expectedVersion) return 'SESSION_CHANGED';
      const logs = manager.getRepository(AuditLog);
      const recent = await logs.countBy({
        userId, action: 'PASSWORD_CHANGE_REJECTED', createdAt: MoreThan(new Date(Date.now() - 15 * 60 * 1000)),
      });
      if (recent >= 5) return 'PASSWORD_RATE_LIMIT';
      if (!await bcrypt.compare(input.currentPassword, user.password)) {
        await logs.save({ action: 'PASSWORD_CHANGE_REJECTED', entityType: 'User', entityId: userId, userId });
        return 'PASSWORD_CURRENT_INVALID';
      }
      if (await bcrypt.compare(input.newPassword, user.password)) return 'PASSWORD_UNCHANGED';
      const password = await bcrypt.hash(input.newPassword, 12);
      await users.update(userId, { password, credentialVersion: user.credentialVersion + 1 });
      await manager.getRepository(RefreshSession).update({ userId }, { revokedAt: new Date() });
      await logs.save({ action: 'MY_PASSWORD_CHANGED', entityType: 'User', entityId: userId, userId });
      return 'OK';
    });
    if (result === 'SESSION_CHANGED') throw new AppError(401, 'Credentials changed', undefined, result);
    if (result === 'PASSWORD_RATE_LIMIT') throw new AppError(429, 'Too many attempts; try again later', undefined, result);
    if (result === 'PASSWORD_CURRENT_INVALID') throw new AppError(403, 'Current password is incorrect', undefined, result);
    if (result === 'PASSWORD_UNCHANGED') throw new AppError(400, 'Choose a different password', undefined, result);
  }
}
