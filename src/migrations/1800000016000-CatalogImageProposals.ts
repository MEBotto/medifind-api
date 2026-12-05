import { MigrationInterface, QueryRunner } from 'typeorm';
export class CatalogImageProposals1800000016000 implements MigrationInterface {
  name = 'CatalogImageProposals1800000016000';
  async up(q: QueryRunner): Promise<void> {
    await q.query("ALTER TYPE \"catalog_requests_type_enum\" ADD VALUE IF NOT EXISTS 'PRODUCT_IMAGES'");
  }
  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query("SELECT EXISTS (SELECT 1 FROM \"catalog_requests\" WHERE type::text = 'PRODUCT_IMAGES') AS used");
    if (row.used) throw new Error('Cannot revert while image proposals exist');
    await q.query('ALTER TYPE "catalog_requests_type_enum" RENAME TO "catalog_requests_type_enum_old"');
    await q.query("CREATE TYPE \"catalog_requests_type_enum\" AS ENUM ('PRODUCT','LABORATORY','CATEGORY')");
    await q.query('ALTER TABLE "catalog_requests" ALTER COLUMN type TYPE "catalog_requests_type_enum" USING type::text::"catalog_requests_type_enum"');
    await q.query('DROP TYPE "catalog_requests_type_enum_old"');
  }
}
