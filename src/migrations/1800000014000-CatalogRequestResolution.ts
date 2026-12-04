import { MigrationInterface, QueryRunner } from 'typeorm';

export class CatalogRequestResolution1800000014000 implements MigrationInterface {
  name = 'CatalogRequestResolution1800000014000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "catalog_requests" ADD COLUMN "reviewedPayload" jsonb, ADD COLUMN "reviewNotes" text, ADD COLUMN "resolvedEntityId" uuid, ADD COLUMN "resolution" varchar(10)');
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "catalog_requests" DROP COLUMN "resolution", DROP COLUMN "resolvedEntityId", DROP COLUMN "reviewNotes", DROP COLUMN "reviewedPayload"');
  }
}
