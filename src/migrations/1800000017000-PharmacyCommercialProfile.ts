import { MigrationInterface, QueryRunner } from 'typeorm';
export class PharmacyCommercialProfile1800000017000 implements MigrationInterface {
  name = 'PharmacyCommercialProfile1800000017000';
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "pharmacies" ADD COLUMN "description" text, ADD COLUMN "commercialEmail" varchar(254), ADD COLUMN "whatsapp" varchar(15), ADD COLUMN "website" varchar(500)');
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "pharmacies" DROP COLUMN "description", DROP COLUMN "commercialEmail", DROP COLUMN "whatsapp", DROP COLUMN "website"');
  }
}
