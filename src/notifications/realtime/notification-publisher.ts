import { EntityManager } from 'typeorm';
import { Notification } from '../models/Notification';

/** PostgreSQL delivers NOTIFY only after the enclosing transaction commits. */
export async function publishNotifications(manager: EntityManager, notifications: Notification | Notification[]): Promise<void> {
  for (const notification of Array.isArray(notifications) ? notifications : [notifications]) {
    await manager.query('SELECT pg_notify($1, $2)', [
      'medifind_notifications', JSON.stringify({ id: notification.id, userId: notification.userId }),
    ]);
  }
}

/** A single private invalidation event per read operation, delivered after commit. */
export async function publishNotificationRead(manager: EntityManager, userId: string): Promise<void> {
  await manager.query('SELECT pg_notify($1, $2)', [
    'medifind_notifications', JSON.stringify({ kind: 'read', userId }),
  ]);
}
