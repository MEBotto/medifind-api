import { MigrationInterface, QueryRunner } from 'typeorm';
export class StockMovements1800000015000 implements MigrationInterface {
  name = 'StockMovements1800000015000';
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE "pharmacy_products" ADD COLUMN "lowStockThreshold" integer NOT NULL DEFAULT 5, ADD CONSTRAINT "CHK_pharmacy_products_low_threshold" CHECK ("lowStockThreshold" >= 0)');
    await q.query(`CREATE TABLE "stock_movements" (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), "pharmacyId" uuid NOT NULL, "listingId" uuid NOT NULL,
      "productName" text NOT NULL, kind varchar(20) NOT NULL, "beforeQuantity" integer NOT NULL,
      "afterQuantity" integer NOT NULL, delta integer NOT NULL, "actorId" uuid, "actorKind" varchar(16) NOT NULL,
      "orderId" uuid, notes text, "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_stock_movement_balance" CHECK ("beforeQuantity" >= 0 AND "afterQuantity" >= 0 AND delta = "afterQuantity" - "beforeQuantity")
    )`);
    await q.query('CREATE INDEX "IDX_stock_movements_pharmacy_date" ON "stock_movements" ("pharmacyId","createdAt",id)');
    await q.query('CREATE INDEX "IDX_stock_movements_listing_date" ON "stock_movements" ("listingId","createdAt",id)');
    await q.query(`INSERT INTO "stock_movements" ("pharmacyId","listingId","productName",kind,"beforeQuantity","afterQuantity",delta,"actorKind")
      SELECT p."pharmacyId",p.id,c.name,'OPENING',0,p.quantity,p.quantity,'SYSTEM'
      FROM "pharmacy_products" p JOIN "catalog_products" c ON c.id=p."productId"`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE "stock_movements"');
    await q.query('ALTER TABLE "pharmacy_products" DROP COLUMN "lowStockThreshold"');
  }
}
