import { MigrationInterface, QueryRunner } from 'typeorm';

export class CredentialVersion1800000010000 implements MigrationInterface {
  name = 'CredentialVersion1800000010000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "users" ADD COLUMN "credentialVersion" integer NOT NULL DEFAULT 0');
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "users" DROP COLUMN "credentialVersion"');
  }
}
