import { MigrationInterface, QueryRunner } from 'typeorm';

export class OrderCheckoutRelations1796000000000 implements MigrationInterface {
  name = 'OrderCheckoutRelations1796000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "orders" ADD COLUMN "pharmacyId" uuid, ADD COLUMN "checkoutTotal" numeric(18,2)');
    await queryRunner.query('ALTER TABLE "order_items" ADD COLUMN "listingId" uuid, ADD COLUMN "unitPrice" numeric(12,2), ADD COLUMN "productName" text');
    await queryRunner.query('ALTER TABLE "orders" ADD CONSTRAINT "FK_orders_pharmacy" FOREIGN KEY ("pharmacyId") REFERENCES "pharmacies"("id") ON DELETE RESTRICT');
    await queryRunner.query('ALTER TABLE "order_items" ADD CONSTRAINT "FK_order_items_listing" FOREIGN KEY ("listingId") REFERENCES "pharmacy_products"("id") ON DELETE RESTRICT');
    await queryRunner.query('CREATE INDEX "IDX_orders_pharmacy" ON "orders" ("pharmacyId")');
    await queryRunner.query('CREATE INDEX "IDX_order_items_listing" ON "order_items" ("listingId")');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Refuse rollback if it would discard checkout history.
    const [row] = await queryRunner.query('SELECT EXISTS (SELECT 1 FROM "orders" WHERE "pharmacyId" IS NOT NULL OR "checkoutTotal" IS NOT NULL) OR EXISTS (SELECT 1 FROM "order_items" WHERE "listingId" IS NOT NULL OR "unitPrice" IS NOT NULL OR "productName" IS NOT NULL) AS used');
    if (row.used) throw new Error('Cannot remove checkout columns containing historical data');
    await queryRunner.query('DROP INDEX "IDX_order_items_listing"');
    await queryRunner.query('DROP INDEX "IDX_orders_pharmacy"');
    await queryRunner.query('ALTER TABLE "order_items" DROP CONSTRAINT "FK_order_items_listing", DROP COLUMN "listingId", DROP COLUMN "unitPrice", DROP COLUMN "productName"');
    await queryRunner.query('ALTER TABLE "orders" DROP CONSTRAINT "FK_orders_pharmacy", DROP COLUMN "pharmacyId", DROP COLUMN "checkoutTotal"');
  }
}
