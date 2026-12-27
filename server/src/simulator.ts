import type { DatabaseSync } from 'node:sqlite';
import { CONFIG } from './config.js';

export const ORDER_LIFECYCLE = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export type OrderStatus = (typeof ORDER_LIFECYCLE)[number] | 'CANCELLED';

export interface OrderUpdateEvent {
  order_id: string;
  user_id: string;
  status: OrderStatus;
  note: string;
  updated_at: string;
  eta_minutes: number;
}

const STATUS_NOTES: Record<string, string> = {
  PLACED: 'Order placed and sent to restaurant.',
  ACCEPTED: 'Restaurant accepted your order and confirmed prep time.',
  PREPARING: 'Chef is preparing your fresh dishes right now.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way.',
  DELIVERED: 'Order delivered! Enjoy your meal.',
  CANCELLED: 'Order was cancelled.',
};

type Listener = (event: OrderUpdateEvent) => void;

const orderListeners = new Map<string, Set<Listener>>();
const userListeners = new Map<string, Set<Listener>>();
const activeTimers = new Map<string, NodeJS.Timeout>();

export function subscribeOrder(orderId: string, listener: Listener): () => void {
  if (!orderListeners.has(orderId)) orderListeners.set(orderId, new Set());
  orderListeners.get(orderId)!.add(listener);
  return () => {
    orderListeners.get(orderId)?.delete(listener);
    if (orderListeners.get(orderId)?.size === 0) orderListeners.delete(orderId);
  };
}

export function subscribeUserOrders(userId: string, listener: Listener): () => void {
  if (!userListeners.has(userId)) userListeners.set(userId, new Set());
  userListeners.get(userId)!.add(listener);
  return () => {
    userListeners.get(userId)?.delete(listener);
    if (userListeners.get(userId)?.size === 0) userListeners.delete(userId);
  };
}

export function emitOrderUpdate(event: OrderUpdateEvent): void {
  orderListeners.get(event.order_id)?.forEach((fn) => {
    try { fn(event); } catch { /* ignore listener errors */ }
  });
  userListeners.get(event.user_id)?.forEach((fn) => {
    try { fn(event); } catch { /* ignore listener errors */ }
  });
}

export function stopOrderSimulation(orderId: string): void {
  const timer = activeTimers.get(orderId);
  if (timer) {
    clearTimeout(timer);
    activeTimers.delete(orderId);
  }
}

export function stopAllSimulations(): void {
  for (const timer of activeTimers.values()) {
    clearTimeout(timer);
  }
  activeTimers.clear();
}

export function advanceOrderOnce(db: DatabaseSync, orderId: string): OrderUpdateEvent | null {
  const row = db
    .prepare('SELECT id, user_id, status, eta_minutes FROM orders WHERE id = ?')
    .get(orderId) as { id: string; user_id: string; status: OrderStatus; eta_minutes: number } | undefined;

  if (!row) {
    stopOrderSimulation(orderId);
    return null;
  }

  if (row.status === 'CANCELLED' || row.status === 'DELIVERED') {
    stopOrderSimulation(orderId);
    return null;
  }

  const idx = ORDER_LIFECYCLE.indexOf(row.status as (typeof ORDER_LIFECYCLE)[number]);
  if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) {
    stopOrderSimulation(orderId);
    return null;
  }

  const nextStatus = ORDER_LIFECYCLE[idx + 1];
  const now = new Date().toISOString();
  const remainingEta =
    nextStatus === 'DELIVERED'
      ? 0
      : Math.max(2, Math.round(row.eta_minutes * (1 - (idx + 1) / (ORDER_LIFECYCLE.length - 0.5))));
  const note = STATUS_NOTES[nextStatus] || `Status updated to ${nextStatus}`;

  db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, orderId);
  db.prepare('INSERT INTO order_events (order_id, status, note, created_at) VALUES (?, ?, ?, ?)').run(
    orderId,
    nextStatus,
    note,
    now
  );

  const event: OrderUpdateEvent = {
    order_id: orderId,
    user_id: row.user_id,
    status: nextStatus,
    note,
    updated_at: now,
    eta_minutes: remainingEta,
  };

  emitOrderUpdate(event);

  if (nextStatus === 'DELIVERED') {
    stopOrderSimulation(orderId);
  }
  return event;
}

export function startOrderSimulation(db: DatabaseSync, orderId: string, stepMs = CONFIG.simulatorStepMs): void {
  stopOrderSimulation(orderId);
  if (stepMs <= 0) return;

  const scheduleNext = () => {
    const timer = setTimeout(() => {
      activeTimers.delete(orderId);
      const updated = advanceOrderOnce(db, orderId);
      if (updated && updated.status !== 'DELIVERED' && updated.status !== 'CANCELLED') {
        scheduleNext();
      }
    }, stepMs);
    timer.unref?.();
    activeTimers.set(orderId, timer);
  };

  scheduleNext();
}
