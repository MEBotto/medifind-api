import { EntityManager, IsNull, MoreThan, Not } from 'typeorm';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { AuditLog } from '@/audit/models/AuditLog';
import { User } from '../models/User';
import { RefreshSession } from '../models/RefreshSession';

export class MySessionsService {
  private async lockAccount(manager: EntityManager, userId: string, version: number, sessionId: string) {
    const user = await manager.getRepository(User).findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
    const repo = manager.getRepository(RefreshSession);
    if (!user || user.credentialVersion !== version || !await repo.existsBy({
      userId, familyId: sessionId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()),
    })) throw new AppError(401, 'Session revoked');
    return repo;
  }

  async list(userId: string, sessionId: string) {
    const rows = await AppDataSource.getRepository(RefreshSession).find({
      where: { userId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      select: { familyId: true, startedAt: true, refreshedAt: true, userAgent: true, expiresAt: true },
      order: { refreshedAt: 'DESC', familyId: 'ASC' },
    });
    const unique = new Map<string, typeof rows[number]>();
    for (const row of rows) if (!unique.has(row.familyId)) unique.set(row.familyId, row);
    return [...unique.values()].map(row => ({
      id: row.familyId, current: row.familyId === sessionId,
      startedAt: row.startedAt, refreshedAt: row.refreshedAt, expiresAt: row.expiresAt,
      userAgent: row.userAgent,
    })).sort((a, b) => Number(b.current) - Number(a.current));
  }

  async revoke(userId: string, version: number, sessionId: string, targetId: string) {
    if (sessionId === targetId) throw new AppError(400, 'Use logout to close the current session', undefined, 'SESSION_CURRENT');
    await AppDataSource.transaction(async manager => {
      const repo = await this.lockAccount(manager, userId, version, sessionId);
      const result = await repo.update({ userId, familyId: targetId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) }, { revokedAt: new Date() });
      if (!result.affected) throw new AppError(404, 'Session not found', undefined, 'SESSION_NOT_FOUND');
      await manager.getRepository(AuditLog).save({ userId, action: 'MY_SESSION_REVOKED', entityType: 'RefreshSession', entityId: targetId });
    });
  }

  async revokeOthers(userId: string, version: number, sessionId: string) {
    await AppDataSource.transaction(async manager => {
      const repo = await this.lockAccount(manager, userId, version, sessionId);
      const result = await repo.update({ userId, familyId: Not(sessionId), revokedAt: IsNull(), expiresAt: MoreThan(new Date()) }, { revokedAt: new Date() });
      if (result.affected) await manager.getRepository(AuditLog).save({
        userId, action: 'MY_OTHER_SESSIONS_REVOKED', entityType: 'User', entityId: userId,
      });
    });
  }
}
