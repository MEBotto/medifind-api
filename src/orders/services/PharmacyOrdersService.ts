import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { Order, OrderState } from '../models/Order';

const nextState: Partial<Record<OrderState, OrderState>> = {
  [OrderState.PENDING]: OrderState.PREPARING,
  [OrderState.PREPARING]: OrderState.READY,
  [OrderState.READY]: OrderState.DELIVERED,
};

export default class PharmacyOrdersService {
  private query(pharmacyId: string) {
    return AppDataSource.getRepository(Order).createQueryBuilder('orders')
      .where('orders.pharmacyId = :pharmacyId', { pharmacyId })
      .select(['orders.id', 'orders.number', 'orders.date', 'orders.checkoutTotal', 'orders.estimatedKnownSubtotal', 'orders.hasUnknownPrice',
        'orders.state', 'orders.voidedAt', 'orders.voidReason']);
  }

  async list(pharmacyId: string, page: number, limit: number, state?: OrderState) {
    const query = this.query(pharmacyId);
    if (state) query.andWhere('orders.state = :state', { state });
    const [orders, total] = await query.orderBy('orders.date', 'DESC')
      .addOrderBy('orders.id', 'ASC').skip((page - 1) * limit).take(limit).getManyAndCount();
    return { orders: orders.map(order => ({ ...order, estimatedTotal: order.checkoutTotal })), total, page, limit };
  }

  async detail(pharmacyId: string, id: string) {
    const order = await this.query(pharmacyId).andWhere('orders.id = :id', { id })
      .leftJoin('orders.items', 'item')
      .leftJoin('item.listing', 'listing')
      .addSelect(['item.id', 'item.amount', 'item.unitPrice', 'item.productName', 'listing.id'])
      .getOne();
    if (!order) throw new AppError(404, 'Order not found');
    return { ...order, estimatedTotal: order.checkoutTotal, items: order.items.map(item => ({ ...item, estimatedUnitPrice: item.unitPrice })) };
  }

  async transition(pharmacyId: string, id: string, state: OrderState) {
    return AppDataSource.transaction(async manager => {
      const repository = manager.getRepository(Order);
      const order = await repository.createQueryBuilder('orders')
        .where('orders.id = :id AND orders.pharmacyId = :pharmacyId', { id, pharmacyId })
        .setLock('pessimistic_write').getOne();
      if (!order) throw new AppError(404, 'Order not found');
      if (order.state !== state) {
        if (nextState[order.state] !== state) throw new AppError(409, 'Invalid order state transition');
        await repository.update({ id }, { state });
      }
      return { id, state };
    });
  }
}
