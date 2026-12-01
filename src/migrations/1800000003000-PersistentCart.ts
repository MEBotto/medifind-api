import { MigrationInterface, QueryRunner } from 'typeorm';

export class PersistentCart1800000003000 implements MigrationInterface {
  name = 'PersistentCart1800000003000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "cart_items" (
        "userId" uuid NOT NULL,
        "listingId" uuid NOT NULL,
        "quantity" integer NOT NULL,
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("userId", "listingId"),
        CONSTRAINT "CHK_cart_items_quantity" CHECK ("quantity" BETWEEN 1 AND 999),
        CONSTRAINT "FK_cart_items_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_cart_items_listing" FOREIGN KEY ("listingId") REFERENCES "pharmacy_products"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query('CREATE INDEX "IDX_cart_items_listing" ON "cart_items" ("listingId")');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "cart_items"');
  }
}
