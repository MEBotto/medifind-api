import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { AuditLog } from '@/audit/models/AuditLog';
import { Customer } from '@/customers/models/Customer';
import { InsurancePlan } from '@/customers/models/InsurancePlan';
import { User } from '../models/User';
import { UpdateMyCoverageDTO } from '../dtos/coverage.dto';
import { EntityManager } from 'typeorm';

function serialize(customer?: Customer) {
  const plan = customer?.insurancePlan;
  if (!plan) return null;
  return {
    insurancePlanId: plan.id,
    planName: plan.description ?? '',
    insuranceId: plan.medicalInsurance?.id ?? null,
    insuranceName: plan.medicalInsurance?.description ?? '',
    active: plan.active === true,
    membershipNumber: customer?.membershipNumber ?? null,
  };
}

export class MyCoverageService {
  async options() {
    const plans = await AppDataSource.getRepository(InsurancePlan).createQueryBuilder('plan')
      .innerJoinAndSelect('plan.medicalInsurance', 'insurance')
      .where('plan.active = true')
      .andWhere("NULLIF(btrim(plan.description), '') IS NOT NULL")
      .andWhere("NULLIF(btrim(insurance.description), '') IS NOT NULL")
      .orderBy('insurance.description', 'ASC').addOrderBy('plan.description', 'ASC').addOrderBy('plan.id', 'ASC')
      .getMany();
    const grouped = new Map<string, { id: string; name: string; plans: { id: string; name: string }[] }>();
    for (const plan of plans) {
      const insurance = plan.medicalInsurance;
      const item = grouped.get(insurance.id) ?? { id: insurance.id, name: insurance.description, plans: [] };
      item.plans.push({ id: plan.id, name: plan.description });
      grouped.set(insurance.id, item);
    }
    return [...grouped.values()];
  }

  private async ownCustomer(manager: EntityManager, userId: string, lock: boolean) {
    const query = manager.getRepository(User).createQueryBuilder('account')
      .leftJoinAndSelect('account.role', 'role')
      .leftJoinAndSelect('account.person', 'person')
      .where('account.id = :userId', { userId });
    if (lock) query.setLock('pessimistic_write', undefined, ['account']);
    const user = await query.getOne();
    if (!user || user.role?.code !== 'CUSTOMER') throw new AppError(403, 'Only customers can manage coverage');
    const customers = await manager.getRepository(Customer).find({
      where: { user: { id: userId } },
      relations: { person: true, insurancePlan: { medicalInsurance: true } },
      take: 2,
    });
    if (customers.length > 1 || (customers[0]?.person && customers[0].person.id !== user.person?.id)) {
      throw new AppError(409, 'Customer profile requires administrator review', undefined, 'COVERAGE_PROFILE_CONFLICT');
    }
    return { user, customer: customers[0] };
  }

  async get(userId: string) {
    const { customer } = await this.ownCustomer(AppDataSource.manager, userId, false);
    return serialize(customer);
  }

  async set(userId: string, input: UpdateMyCoverageDTO | null) {
    return AppDataSource.transaction(async manager => {
      const { user, customer } = await this.ownCustomer(manager, userId, true);
      const repo = manager.getRepository(Customer);
      if (!input) {
        if (customer && (customer.insurancePlan || customer.membershipNumber != null)) {
          // Retain the customer and its order history; clear only coverage.
          await manager.query('UPDATE "customers" SET "idInsurancePlan" = NULL, "membershipNumber" = NULL WHERE "id" = $1', [customer.id]);
          await manager.getRepository(AuditLog).save({ action: 'MY_COVERAGE_REMOVED', entityType: 'Customer', entityId: customer.id, userId });
        }
        return null;
      }
      if (!user.person?.name?.trim() || !user.person?.surname?.trim()) {
        throw new AppError(409, 'Complete personal details before adding coverage', undefined, 'COVERAGE_PERSON_REQUIRED');
      }
      const plan = await manager.getRepository(InsurancePlan).createQueryBuilder('plan')
        .innerJoinAndSelect('plan.medicalInsurance', 'insurance')
        .where('plan.id = :id AND plan.active = true', { id: input.insurancePlanId })
        .andWhere("NULLIF(btrim(plan.description), '') IS NOT NULL")
        .andWhere("NULLIF(btrim(insurance.description), '') IS NOT NULL")
        .setLock('pessimistic_read', undefined, ['plan']).getOne();
      if (!plan) throw new AppError(422, 'Coverage plan is not available', undefined, 'COVERAGE_PLAN_UNAVAILABLE');

      const record = customer ?? repo.create({ user, person: user.person });
      if (customer && customer.person?.id === user.person.id &&
          customer.insurancePlan?.id === plan.id && customer.membershipNumber === input.membershipNumber) {
        return serialize(customer);
      }
      record.person = user.person;
      record.insurancePlan = plan;
      record.membershipNumber = input.membershipNumber;
      const saved = await repo.save(record);
      await manager.getRepository(AuditLog).save({
        action: 'MY_COVERAGE_UPDATED', entityType: 'Customer', entityId: saved.id, userId,
        metadata: { changedFields: ['insurancePlan', 'membershipNumber'] },
      });
      return serialize(saved);
    });
  }
}
