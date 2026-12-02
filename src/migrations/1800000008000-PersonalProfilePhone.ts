import { MigrationInterface, QueryRunner } from 'typeorm';

export class PersonalProfilePhone1800000008000 implements MigrationInterface {
  name = 'PersonalProfilePhone1800000008000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "people" ADD COLUMN "phone" varchar(30)');
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "people" DROP COLUMN "phone"');
  }
}
