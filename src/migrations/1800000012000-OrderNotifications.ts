import { MigrationInterface, QueryRunner } from 'typeorm';

export class OrderNotifications1800000012000 implements MigrationInterface {
  name = 'OrderNotifications1800000012000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "notifications" ADD COLUMN "orderId" uuid');
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "notifications" DROP COLUMN "orderId"');
  }
}
