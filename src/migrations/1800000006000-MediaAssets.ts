import { MigrationInterface, QueryRunner } from 'typeorm';

export class MediaAssets1800000006000 implements MigrationInterface {
  name = 'MediaAssets1800000006000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "media_assets" (
      "id" uuid NOT NULL,
      "provider" varchar(32) NOT NULL,
      "storageKey" varchar(255) NOT NULL,
      "category" varchar(32) NOT NULL,
      "state" varchar(16) NOT NULL,
      "mimeType" varchar(64) NOT NULL,
      "size" integer NOT NULL,
      "width" integer NOT NULL,
      "height" integer NOT NULL,
      "checksum" varchar(64) NOT NULL,
      "uploadedBy" uuid,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_media_assets" PRIMARY KEY ("id"),
      CONSTRAINT "CHK_media_category" CHECK ("category" IN ('avatar', 'product', 'pharmacy-logo', 'pharmacy-cover')),
      CONSTRAINT "CHK_media_state" CHECK ("state" IN ('staged', 'ready', 'deleting')),
      CONSTRAINT "CHK_media_dimensions" CHECK ("width" > 0 AND "height" > 0 AND "size" > 0)
    )`);
    await queryRunner.query('CREATE UNIQUE INDEX "UQ_media_provider_key" ON "media_assets" ("provider", "storageKey")');
    await queryRunner.query('CREATE INDEX "IDX_media_state_created" ON "media_assets" ("state", "createdAt")');
    await queryRunner.query('ALTER TABLE "users" ADD COLUMN "avatarId" uuid');
    await queryRunner.query('ALTER TABLE "users" ADD CONSTRAINT "FK_users_avatar" FOREIGN KEY ("avatarId") REFERENCES "media_assets" ("id") ON DELETE SET NULL');
    await queryRunner.query('CREATE UNIQUE INDEX "UQ_users_avatar" ON "users" ("avatarId")');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [row] = await queryRunner.query('SELECT EXISTS (SELECT 1 FROM "media_assets") AS used');
    if (row.used) throw new Error('Cannot discard existing media metadata; clean up assets first');
    await queryRunner.query('DROP INDEX "UQ_users_avatar"');
    await queryRunner.query('ALTER TABLE "users" DROP CONSTRAINT "FK_users_avatar", DROP COLUMN "avatarId"');
    await queryRunner.query('DROP TABLE "media_assets"');
  }
}
