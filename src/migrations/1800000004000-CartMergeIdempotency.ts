import { MigrationInterface, QueryRunner } from 'typeorm';

export class CartMergeIdempotency1800000004000 implements MigrationInterface {
  name = 'CartMergeIdempotency1800000004000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "cart_merge_idempotency" (
      "userId" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "key" uuid NOT NULL,
      "requestHash" varchar(64) NOT NULL,
      "adjustments" jsonb NOT NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY ("userId", "key")
    )`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "cart_merge_idempotency"');
  }
}
