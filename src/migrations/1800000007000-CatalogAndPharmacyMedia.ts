import { MigrationInterface, QueryRunner } from 'typeorm';
export class CatalogAndPharmacyMedia1800000007000 implements MigrationInterface {
  name = 'CatalogAndPharmacyMedia1800000007000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "product_images" (
      "assetId" uuid NOT NULL, "productId" uuid, "requestId" uuid, "position" integer NOT NULL,
      CONSTRAINT "PK_product_images" PRIMARY KEY ("assetId"),
      CONSTRAINT "FK_product_images_asset" FOREIGN KEY ("assetId") REFERENCES "media_assets"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_product_images_product" FOREIGN KEY ("productId") REFERENCES "catalog_products"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_product_images_request" FOREIGN KEY ("requestId") REFERENCES "catalog_requests"("id") ON DELETE CASCADE,
      CONSTRAINT "CHK_product_images_owner" CHECK (("productId" IS NULL) <> ("requestId" IS NULL)),
      CONSTRAINT "CHK_product_images_position" CHECK ("position" >= 0 AND "position" < 8)
    )`);
    await q.query('CREATE UNIQUE INDEX "IDX_product_images_product_position" ON "product_images" ("productId","position")');
    await q.query('CREATE UNIQUE INDEX "IDX_product_images_request_position" ON "product_images" ("requestId","position")');
    for (const field of ['logo', 'cover']) {
      await q.query('ALTER TABLE "pharmacies" ADD COLUMN "' + field + 'Id" uuid');
      await q.query('ALTER TABLE "pharmacies" ADD CONSTRAINT "FK_pharmacies_' + field + '" FOREIGN KEY ("' + field + 'Id") REFERENCES "media_assets" ("id") ON DELETE SET NULL');
      await q.query('CREATE UNIQUE INDEX "UQ_pharmacies_' + field + '" ON "pharmacies" ("' + field + 'Id")');
    }
  }
  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query(`SELECT EXISTS (SELECT 1 FROM "media_assets" WHERE "category" <> 'avatar') AS used`);
    if (row.used) throw new Error('Clean up product and pharmacy media before reverting');
    for (const field of ['cover', 'logo']) {
      await q.query('DROP INDEX "UQ_pharmacies_' + field + '"');
      await q.query('ALTER TABLE "pharmacies" DROP CONSTRAINT "FK_pharmacies_' + field + '", DROP COLUMN "' + field + 'Id"');
    }
    await q.query('DROP TABLE "product_images"');
  }
}
