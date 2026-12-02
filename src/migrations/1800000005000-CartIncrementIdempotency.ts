import { MigrationInterface, QueryRunner } from 'typeorm';

export class CartIncrementIdempotency1800000005000 implements MigrationInterface {
  name = 'CartIncrementIdempotency1800000005000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "cart_increment_idempotency" (
      "userId" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "key" uuid NOT NULL,
      "requestHash" varchar(64) NOT NULL,
      "rejection" text,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY ("userId", "key")
    )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [row] = await queryRunner.query('SELECT EXISTS (SELECT 1 FROM "cart_increment_idempotency") AS used');
    if (row.used) throw new Error('Cannot discard cart increment idempotency history');
    await queryRunner.query('DROP TABLE "cart_increment_idempotency"');
  }
}
