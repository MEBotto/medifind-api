import AppDataSource from '@/data-source';
import { RolePermission } from '../models/RolePermission';

export async function getEffectivePermissions(userId: string): Promise<string[]> {
  const rows = await AppDataSource.getRepository(RolePermission)
    .createQueryBuilder('assignment')
    .innerJoin('assignment.role', 'role')
    .innerJoin('role.users', 'account', 'account.id = :userId', { userId })
    .innerJoin('assignment.permission', 'permission')
    .select('permission.code', 'code')
    .distinct(true)
    .orderBy('permission.code', 'ASC')
    .getRawMany<{ code: string }>();
  return rows.map(row => row.code);
}
