import { MigrationInterface, QueryRunner } from 'typeorm';

export class CustomerMembershipNumber1800000009000 implements MigrationInterface {
  name = 'CustomerMembershipNumber1800000009000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "customers" ADD COLUMN "membershipNumber" varchar(64)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "customers" DROP COLUMN "membershipNumber"');
  }
}
