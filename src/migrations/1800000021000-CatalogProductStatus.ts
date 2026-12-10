import { MigrationInterface, QueryRunner } from 'typeorm';
export class CatalogProductStatus1800000021000 implements MigrationInterface {
  name = 'CatalogProductStatus1800000021000';
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "catalog_products" ADD COLUMN "active" boolean NOT NULL DEFAULT true, ADD COLUMN "deactivationReason" varchar(500), ADD COLUMN "statusChangedAt" timestamptz');
    await q.query('ALTER TABLE "catalog_products" ADD CONSTRAINT "CHK_catalog_product_status_reason" CHECK ("active" OR ("deactivationReason" IS NOT NULL AND length(trim("deactivationReason")) >= 3))');
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "catalog_products" DROP CONSTRAINT "CHK_catalog_product_status_reason", DROP COLUMN "statusChangedAt", DROP COLUMN "deactivationReason", DROP COLUMN "active"');
  }
}
