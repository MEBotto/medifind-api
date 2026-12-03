import { MigrationInterface, QueryRunner } from 'typeorm';

export class SessionDetails1800000011000 implements MigrationInterface {
  name = 'SessionDetails1800000011000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "refresh_sessions" ADD COLUMN "startedAt" timestamptz, ADD COLUMN "refreshedAt" timestamptz, ADD COLUMN "userAgent" varchar(512)');
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "refresh_sessions" DROP COLUMN "userAgent", DROP COLUMN "refreshedAt", DROP COLUMN "startedAt"');
  }
}
