import { MigrationInterface, QueryRunner } from 'typeorm';
export class PharmacySpecialHours1800000018000 implements MigrationInterface {
  name = 'PharmacySpecialHours1800000018000';
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "pharmacies" ADD COLUMN "specialHours" jsonb NOT NULL DEFAULT \'[]\'::jsonb');
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "pharmacies" DROP COLUMN "specialHours"');
  }
}
