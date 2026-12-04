import { notifyOrderChange } from './OrderNotificationService';
import { productImages } from '@/media/services/MediaPresentation';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { EntityManager } from 'typeorm';
import { AuditLog } from '@/audit/models/AuditLog';
import type { PharmacyOrdersQuery } from '../dtos/pharmacy-orders-query.dto';
import { getPharmacyOrderActivity } from './PharmacyOrderActivityService';
import { Order, OrderState } from '../models/Order';

import { canPharmacyTransition } from '../utils/order-transitions';

export default class PharmacyOrdersService {
  private query(pharmacyId: string, manager: EntityManager = AppDataSource.manager) {
    return manager.getRepository(Order).createQueryBuilder('orders')
      .leftJoin('orders.customer', 'customer')
      .leftJoin('customer.user', 'account')
      .leftJoin('customer.person', 'person')
      .leftJoin('account.person', 'accountPerson')
      .where('orders.pharmacyId = :pharmacyId', { pharmacyId })
      .select(['orders.id', 'orders.number', 'orders.date', 'orders.checkoutTotal', 'orders.estimatedKnownSubtotal', 'orders.hasUnknownPrice',
        'orders.state', 'orders.voidedAt', 'orders.voidReason', 'customer.id', 'account.id', 'account.username',
        'person.id', 'person.name', 'person.surname', 'accountPerson.id', 'accountPerson.name', 'accountPerson.surname']);
  }

  private serialize(order: Order) {
    const customer = order.customer;
    const person = customer?.person ?? customer?.user?.person;
    return {
      id: order.id, number: order.number, date: order.date, state: order.state,
      estimatedTotal: order.checkoutTotal, totalPrice: order.checkoutTotal,
      estimatedKnownSubtotal: order.estimatedKnownSubtotal, hasUnknownPrice: order.hasUnknownPrice,
      voidedAt: order.voidedAt, voidReason: order.voidReason,
      customer: customer ? {
        id: customer.id, username: customer.user?.username ?? null,
        firstName: person?.name ?? null, lastName: person?.surname ?? null,
      } : null,
    };
  }

  async findPage(pharmacyId: string, filters: PharmacyOrdersQuery) {
    return AppDataSource.transaction('REPEATABLE READ', async manager => {
      const owned = this.query(pharmacyId, manager);
      const matching = owned.clone();
      // Orders.date is a legacy timestamp without time zone; use the stored calendar dates.
      if (filters.dateFrom) matching.andWhere('orders.date >= CAST(:dateFrom AS date)', { dateFrom: filters.dateFrom });
      if (filters.dateTo) matching.andWhere("orders.date < CAST(:dateTo AS date) + INTERVAL '1 day'", { dateTo: filters.dateTo });
      const search = filters.search.trim();
      const exactNumber = /^#\s*(\d+)$/.exec(search);
      if (exactNumber) {
        matching.andWhere('CAST(orders.number AS text) = :number', { number: exactNumber[1].replace(/^0+(?=\d)/, '') });
      } else if (search) {
        const normalize = (expression: string) => "translate(lower(" + expression + "), 'áéíóúüñ', 'aeiouun')";
        const fields = ['CAST(orders.number AS text)', 'CAST(orders.id AS text)', "COALESCE(account.username, '')",
          "CASE WHEN person.id IS NOT NULL THEN concat_ws(' ', person.name, person.surname) ELSE concat_ws(' ', accountPerson.name, accountPerson.surname) END"];
        matching.andWhere('(' + fields.map(field => 'strpos(' + normalize(field) + ', ' + normalize(':search') + ') > 0').join(' OR ') + ')', { search });
      }
      const groups = await matching.clone().select('orders.state', 'state').addSelect('COUNT(*)', 'count')
        .groupBy('orders.state').getRawMany<{ state: OrderState; count: string }>();
      const stateCounts = { pending: 0, preparing: 0, ready: 0, delivered: 0, cancelled: 0 };
      for (const group of groups) stateCounts[group.state] = Number(group.count);
      const searchTotal = Object.values(stateCounts).reduce((sum, value) => sum + value, 0);
      const historyTotal = search || filters.dateFrom || filters.dateTo ? await owned.getCount() : searchTotal;
      const total = filters.state ? stateCounts[filters.state] : searchTotal;
      const totalPages = Math.ceil(total / filters.limit);
      const page = Math.min(filters.page, Math.max(1, totalPages));
      const results = matching.clone();
      if (filters.state) results.andWhere('orders.state = :state', { state: filters.state });
      const orders = total === 0 ? [] : await results.orderBy('orders.date', filters.sort === 'oldest' ? 'ASC' : 'DESC')
        .addOrderBy('orders.id', 'ASC').skip((page - 1) * filters.limit).take(filters.limit).getMany();
      return { orders: orders.map(order => this.serialize(order)), total, page, limit: filters.limit, totalPages, historyTotal, stateCounts };
    });
  }

  async list(pharmacyId: string, page: number, limit: number, state?: OrderState) {
    const query = this.query(pharmacyId);
    if (state) query.andWhere('orders.state = :state', { state });
    const [orders, total] = await query.orderBy('orders.date', 'DESC')
      .addOrderBy('orders.id', 'ASC').skip((page - 1) * limit).take(limit).getManyAndCount();
    return { orders: orders.map(order => this.serialize(order)), total, page, limit };
  }

  async detail(pharmacyId: string, id: string) {
    return AppDataSource.transaction('REPEATABLE READ', async manager => {
    const order = await this.query(pharmacyId, manager).andWhere('orders.id = :id', { id })
      .leftJoin('orders.voidedByUser', 'voidedByUser').addSelect('voidedByUser.id')
      .leftJoin('orders.items', 'item')
      .leftJoin('item.listing', 'listing')
      .leftJoin('listing.product', 'catalogProduct')
      .addSelect(['item.id', 'item.amount', 'item.unitPrice', 'item.productName', 'listing.id', 'catalogProduct.id'])
      .getOne();
    if (!order) throw new AppError(404, 'Order not found');
    const galleries = await productImages(order.items.flatMap(item => item.listing?.product?.id ? [item.listing.product.id] : []));
    const activity = await getPharmacyOrderActivity(manager, pharmacyId, order);
    return { ...this.serialize(order), activity, items: order.items.map(item => ({
      id: item.id, amount: item.amount, productName: item.productName, price: item.unitPrice,
      listingId: item.listing?.id ?? null, estimatedUnitPrice: item.unitPrice, imageUrl: galleries.get(item.listing?.product?.id ?? '')?.[0]?.imageUrl ?? null,
    })) };
    });
  }

  async transition(pharmacyId: string, id: string, state: OrderState, actorId?: string) {
    return AppDataSource.transaction(async manager => {
      const repository = manager.getRepository(Order);
      const order = await repository.createQueryBuilder('orders')
        .where('orders.id = :id AND orders.pharmacyId = :pharmacyId', { id, pharmacyId })
        .setLock('pessimistic_write').getOne();
      if (!order) throw new AppError(404, 'Order not found');
      if (!canPharmacyTransition(order.state, state)) throw new AppError(409, 'Invalid order state transition');
      if (order.state !== state) {
        await repository.update({ id }, { state });
        if (actorId) await manager.getRepository(AuditLog).save({ userId: actorId, pharmacyId, action: 'PHARMACY_ORDER_TRANSITION', entityType: 'Order', entityId: id, oldValues: { state: order.state }, newValues: { state } });
        await notifyOrderChange(manager, order, pharmacyId, state);
      }
      return { id, state };
    });
  }
}
