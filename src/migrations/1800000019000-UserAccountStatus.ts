import { MigrationInterface, QueryRunner } from 'typeorm';
export class UserAccountStatus1800000019000 implements MigrationInterface {
  name = 'UserAccountStatus1800000019000';
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "users" ADD COLUMN "active" boolean NOT NULL DEFAULT true');
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "users" DROP COLUMN "active"');
  }
}
