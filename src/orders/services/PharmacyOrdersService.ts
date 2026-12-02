import { productImages } from '@/media/services/MediaPresentation';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { Order, OrderState } from '../models/Order';

import { canPharmacyTransition } from '../utils/order-transitions';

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
      .leftJoin('listing.product', 'catalogProduct')
      .addSelect(['item.id', 'item.amount', 'item.unitPrice', 'item.productName', 'listing.id', 'catalogProduct.id'])
      .getOne();
    if (!order) throw new AppError(404, 'Order not found');
    const galleries = await productImages(order.items.flatMap(item => item.listing?.product?.id ? [item.listing.product.id] : []));
    return { ...order, estimatedTotal: order.checkoutTotal, items: order.items.map(item => ({
      ...item, estimatedUnitPrice: item.unitPrice, imageUrl: galleries.get(item.listing?.product?.id ?? '')?.[0]?.imageUrl ?? null,
    })) };
  }

  async transition(pharmacyId: string, id: string, state: OrderState) {
    return AppDataSource.transaction(async manager => {
      const repository = manager.getRepository(Order);
      const order = await repository.createQueryBuilder('orders')
        .where('orders.id = :id AND orders.pharmacyId = :pharmacyId', { id, pharmacyId })
        .setLock('pessimistic_write').getOne();
      if (!order) throw new AppError(404, 'Order not found');
      if (!canPharmacyTransition(order.state, state)) throw new AppError(409, 'Invalid order state transition');
      if (order.state !== state) {
        await repository.update({ id }, { state });
      }
      return { id, state };
    });
  }
}
