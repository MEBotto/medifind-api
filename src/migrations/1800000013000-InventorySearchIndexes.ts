import { MigrationInterface, QueryRunner } from 'typeorm';

export class InventorySearchIndexes1800000013000 implements MigrationInterface {
  name = 'InventorySearchIndexes1800000013000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await queryRunner.query(`CREATE INDEX "IDX_inventory_search_product_name" ON "catalog_products" USING gin (translate(lower(COALESCE("name", '')), 'áéíóúüñ', 'aeiouun') gin_trgm_ops)`);
    await queryRunner.query(`CREATE INDEX "IDX_inventory_search_product_barcode" ON "catalog_products" USING gin (translate(lower(COALESCE("barcode", '')), 'áéíóúüñ', 'aeiouun') gin_trgm_ops)`);
    await queryRunner.query(`CREATE INDEX "IDX_inventory_search_product_presentation" ON "catalog_products" USING gin (translate(lower(COALESCE("presentation", '')), 'áéíóúüñ', 'aeiouun') gin_trgm_ops)`);
    await queryRunner.query(`CREATE INDEX "IDX_inventory_search_lab_name" ON "laboratories" USING gin (translate(lower(COALESCE("name", '')), 'áéíóúüñ', 'aeiouun') gin_trgm_ops)`);
    await queryRunner.query(`CREATE INDEX "IDX_inventory_search_category_name" ON "categories" USING gin (translate(lower(COALESCE("name", '')), 'áéíóúüñ', 'aeiouun') gin_trgm_ops)`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_inventory_search_product_name"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_inventory_search_product_barcode"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_inventory_search_product_presentation"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_inventory_search_lab_name"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_inventory_search_category_name"');
    // Do not remove a shared extension used by other indexes/applications.
  }
}
