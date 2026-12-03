import { In, type EntityManager } from 'typeorm';
import { AuditLog } from '@/audit/models/AuditLog';
import { User } from '@/users/models/User';
import { Order, OrderState } from '../models/Order';

interface ActivityEvent {
  id: string;
  kind: 'registered' | 'state_changed' | 'cancelled';
  state: OrderState | null;
  occurredAt: Date | null;
  actor: { kind: 'staff' | 'customer' | 'unknown'; username: string | null };
}

const unknownActor = { kind: 'unknown', username: null } as const;
const transitionStates = [OrderState.PREPARING, OrderState.READY, OrderState.DELIVERED];

export async function getPharmacyOrderActivity(manager: EntityManager, pharmacyId: string, order: Order): Promise<ActivityEvent[]> {
  const logs = await manager.getRepository(AuditLog).find({
    where: { entityType: 'Order', entityId: order.id, pharmacyId, action: In(['PHARMACY_ORDER_TRANSITION', 'PHARMACY_ORDER_CANCELLED', 'CUSTOMER_ORDER_CANCELLED']) },
    order: { createdAt: 'ASC', id: 'ASC' },
  });
  const staffIds = [...new Set(logs.filter(log => log.action !== 'CUSTOMER_ORDER_CANCELLED').flatMap(log => log.userId ? [log.userId] : []))];
  const users = staffIds.length ? await manager.getRepository(User).find({
    select: { id: true, username: true }, where: { id: In(staffIds) },
  }) : [];
  const names = new Map(users.map(user => [user.id, user.username]));
  const staffActor = (log: AuditLog): ActivityEvent['actor'] => ({
    kind: 'staff', username: log.userId ? names.get(log.userId) ?? null : null,
  });
  // Historic orders may have been imported in a terminal state. Do not invent a pending transition.
  const events: ActivityEvent[] = [{
    id: 'registered:' + order.id, kind: 'registered', state: null,
    occurredAt: order.date ?? null, actor: unknownActor,
  }];
  for (const log of logs) {
    const state = log.newValues?.state;
    if (log.action !== 'PHARMACY_ORDER_TRANSITION' || !transitionStates.includes(state as OrderState)) continue;
    events.push({ id: log.id, kind: 'state_changed', state: state as OrderState, occurredAt: log.createdAt, actor: staffActor(log) });
  }
  if (order.state === OrderState.CANCELLED) {
    const cancellation = logs.find(log => log.action === 'PHARMACY_ORDER_CANCELLED' || log.action === 'CUSTOMER_ORDER_CANCELLED');
    const actor: ActivityEvent['actor'] = cancellation
      ? cancellation.action === 'CUSTOMER_ORDER_CANCELLED' ? { kind: 'customer', username: null } : staffActor(cancellation)
      : order.voidedByUser?.id && order.voidedByUser.id === order.customer?.user?.id
        ? { kind: 'customer', username: null } : unknownActor;
    events.push({
      id: cancellation?.id ?? 'cancelled:' + order.id, kind: 'cancelled', state: OrderState.CANCELLED,
      occurredAt: order.voidedAt ?? cancellation?.createdAt ?? null, actor,
    });
  }
  return events;
}
