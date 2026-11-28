import AppDataSource from '@/data-source';
import { Order } from '../models/Order';

export default class CustomerOrdersRepository {
  private ownedOrders(userId: string) {
    return AppDataSource.getRepository(Order)
      .createQueryBuilder('orders')
      .innerJoin('orders.customer', 'customer')
      .innerJoin('customer.user', 'owner')
      .where('owner.id = :userId', { userId })
      .select(['orders.id', 'orders.number', 'orders.date', 'orders.totalPrice',
        'orders.state', 'orders.voidedAt', 'orders.voidReason']);
  }

  async findAll(userId: string, page: number, limit: number) {
    return this.ownedOrders(userId)
      .orderBy('orders.date', 'DESC')
      .addOrderBy('orders.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
  }

  async findById(userId: string, id: string) {
    return this.ownedOrders(userId)
      .andWhere('orders.id = :id', { id })
      .leftJoin('orders.items', 'item')
      .addSelect(['item.id', 'item.amount', 'item.price'])
      .getOne();
  }
}
