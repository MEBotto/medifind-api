import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReservationEstimates1796000000002 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "orders" ADD COLUMN "estimatedKnownSubtotal" numeric(18,2), ADD COLUMN "hasUnknownPrice" boolean');
    await queryRunner.query('UPDATE "orders" SET "estimatedKnownSubtotal" = "checkoutTotal", "hasUnknownPrice" = false WHERE "checkoutTotal" IS NOT NULL');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "orders" DROP COLUMN "hasUnknownPrice", DROP COLUMN "estimatedKnownSubtotal"');
  }
}
