import { MigrationInterface, QueryRunner } from 'typeorm';

export class CheckoutIdempotency1796000000001 implements MigrationInterface {
  name = 'CheckoutIdempotency1796000000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "checkout_idempotency" (
      "userId" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
      "key" uuid NOT NULL,
      "requestHash" varchar(64) NOT NULL,
      "response" jsonb,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY ("userId", "key")
    )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [row] = await queryRunner.query('SELECT EXISTS (SELECT 1 FROM "checkout_idempotency") AS used');
    if (row.used) throw new Error('Cannot discard checkout idempotency history');
    await queryRunner.query('DROP TABLE "checkout_idempotency"');
  }
}
