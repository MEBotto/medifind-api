import { recordStockMovement, notifyStockThreshold } from '@/products/services/StockMovementService';
import { notifyOrderChange } from './OrderNotificationService';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { Order, OrderState } from '../models/Order';
import { OrderItem } from '../models/OrderItem';
import { AuditLog } from '@/audit/models/AuditLog';
import { canCustomerCancel, canPharmacyCancel } from '../utils/order-transitions';

export default class CancelOrderService {
  async cancel(userId: string, orderId: string, reason: string) {
    return this.cancelScoped(userId, orderId, reason);
  }

  async cancelForPharmacy(actorId: string, pharmacyId: string, orderId: string, reason: string) {
    return this.cancelScoped(actorId, orderId, reason, pharmacyId);
  }

  private async cancelScoped(userId: string, orderId: string, reason: string, pharmacyId?: string) {
    return AppDataSource.transaction(async manager => {
      const orders = manager.getRepository(Order);
      const query = orders.createQueryBuilder('orders')
        .leftJoinAndSelect('orders.pharmacy', 'pharmacy')
        .where('orders.id = :orderId', { orderId });
      if (pharmacyId) {
        query.andWhere('orders.pharmacyId = :pharmacyId', { pharmacyId });
      } else {
        query.innerJoin('orders.customer', 'customer').innerJoin('customer.user', 'owner')
          .andWhere('owner.id = :userId', { userId });
      }
      const order = await query.setLock('pessimistic_write', undefined, ['orders'])
        .getOne();
      if (!order) throw new AppError(404, 'Order not found');
      if (order.state === OrderState.CANCELLED) {
        return { id: order.id, state: order.state, voidedAt: order.voidedAt, voidReason: order.voidReason };
      }
      if (!(pharmacyId ? canPharmacyCancel(order.state) : canCustomerCancel(order.state)) || !order.pharmacy) {
        throw new AppError(409, 'Order cannot be cancelled automatically');
      }
      const items = await manager.getRepository(OrderItem).find({
        where: { order: { id: orderId } },
        relations: { listing: true },
      });
      if (!items.length) throw new AppError(409, 'Order has no inventory records');
      const quantities = new Map<string, number>();
      for (const item of items) {
        if (!item.listing || !Number.isSafeInteger(item.amount) || item.amount <= 0) {
          throw new AppError(409, 'Order inventory records are incomplete');
        }
        quantities.set(item.listing.id, (quantities.get(item.listing.id) ?? 0) + item.amount);
      }
      const inventory = manager.getRepository(PharmacyProduct);
      const ids = [...quantities.keys()].sort();
      const listings = await inventory.createQueryBuilder('listing')
        .innerJoinAndSelect('listing.product','product').innerJoinAndSelect('listing.pharmacy','pharmacy')
        .where('listing.id IN (:...ids)', { ids })
        .andWhere('listing.pharmacyId = :inventoryPharmacyId', { inventoryPharmacyId: order.pharmacy.id })
        .orderBy('listing.id', 'ASC')
        .setLock('pessimistic_write',undefined,['listing'])
        .getMany();
      if (listings.length !== ids.length) throw new AppError(409, 'Inventory records unavailable');
      for (const listing of listings) {
        const before = {...listing};
        const amount = quantities.get(listing.id)!;
        if (listing.quantity + amount > 2147483647) throw new AppError(409,'Stock limit exceeded');
        await inventory.increment({id:listing.id},'quantity',amount);
        listing.quantity += amount;
        await recordStockMovement(manager,listing,before.quantity,{kind:'CANCELLATION',actorKind:pharmacyId?'STAFF':'CUSTOMER',actorId:userId,orderId:order.id});
        await notifyStockThreshold(manager,listing,before);
      }
      const previousState = order.state;
      order.state = OrderState.CANCELLED;
      order.voidedAt = new Date();
      order.voidReason = reason;
      await orders.save(order);
      await orders.createQueryBuilder().update(Order)
        .set({ voidedByUser: { id: userId } }).where('id = :orderId', { orderId }).execute();
      await manager.getRepository(AuditLog).save({ userId, pharmacyId: order.pharmacy.id,
        action: pharmacyId ? 'PHARMACY_ORDER_CANCELLED' : 'CUSTOMER_ORDER_CANCELLED', entityType: 'Order', entityId: order.id,
        oldValues: { state: previousState }, newValues: { state: OrderState.CANCELLED } });
      await notifyOrderChange(manager, order, order.pharmacy.id, OrderState.CANCELLED);
      return { id: order.id, state: order.state, voidedAt: order.voidedAt, voidReason: order.voidReason };
    });
  }
}
