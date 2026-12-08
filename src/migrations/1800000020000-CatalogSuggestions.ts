import { MigrationInterface, QueryRunner } from 'typeorm';
import { normalizeCatalogSearchField } from '../products/services/inventory-search';

export class CatalogSuggestions1800000020000 implements MigrationInterface {
  name = 'CatalogSuggestions1800000020000';
  async up(q: QueryRunner): Promise<void> {
    await q.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    for (const [table, index] of [
      ['catalog_products', 'IDX_suggestions_product_name'],
      ['laboratories', 'IDX_suggestions_lab_name'],
      ['categories', 'IDX_suggestions_category_name'],
    ]) {
      await q.query('CREATE INDEX "' + index + '" ON "' + table + '" USING gin ((' + normalizeCatalogSearchField('"name"') + ') gin_trgm_ops)');
    }
  }
  async down(q: QueryRunner): Promise<void> {
    for (const index of ['IDX_suggestions_product_name', 'IDX_suggestions_lab_name', 'IDX_suggestions_category_name']) {
      await q.query('DROP INDEX IF EXISTS "' + index + '"');
    }
    // pg_trgm may be used by other modules; intentionally retain it.
  }
}
