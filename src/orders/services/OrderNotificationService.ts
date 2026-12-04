import type { EntityManager } from 'typeorm';
import { User } from '@/users/models/User';
import { Notification } from '@/notifications/models/Notification';
import { publishNotifications } from '@/notifications/realtime/notification-publisher';
import { Order, OrderState } from '../models/Order';

const messages = {
  pending: ['Pedido registrado', 'Se registró una nueva reserva.'],
  preparing: ['Pedido en preparación', 'Comenzó la preparación de la reserva.'],
  ready: ['Pedido listo para retirar', 'La reserva está lista para retirar.'],
  delivered: ['Pedido entregado', 'Se confirmó la entrega de la reserva.'],
  cancelled: ['Pedido cancelado', 'La reserva fue cancelada.'],
} satisfies Record<OrderState, [string, string]>;

/** Must be called once per committed business transition, inside its transaction. */
export async function notifyOrderChange(manager: EntityManager, order: Pick<Order, 'id' | 'number'>,
  pharmacyId: string, state: OrderState): Promise<void> {
  const customer = await manager.getRepository(Order).createQueryBuilder('orders')
    .innerJoin('orders.customer', 'customer')
    .innerJoin('customer.user', 'account')
    .innerJoin('account.role', 'role')
    .where('orders.id = :id AND role.code = :role', { id: order.id, role: 'CUSTOMER' })
    .select('account.id', 'id').getRawOne<{ id: string }>();
  const staff = await manager.getRepository(User).createQueryBuilder('account')
    .innerJoin('account.role', 'role')
    .innerJoin('account.pharmacy', 'pharmacy')
    .where('pharmacy.id = :pharmacyId AND role.code = :role', { pharmacyId, role: 'PHARMACIST' })
    .select('account.id', 'id').getRawMany<{ id: string }>();
  const recipients = [...new Set([...staff.map(user => user.id), ...(customer ? [customer.id] : [])])];
  if (!recipients.length) return;
  const [title, message] = messages[state];
  const repo = manager.getRepository(Notification);
  // Deliberately exclude medical products, customer identity, price and cancellation reason.
  const notifications = await repo.save(recipients.map(userId => repo.create({
    userId, type: 'ORDER_' + state.toUpperCase(), title, message: 'Pedido #' + order.number + '. ' + message,
    orderId: order.id, catalogRequestId: null,
  })));
  await publishNotifications(manager, notifications);
}
