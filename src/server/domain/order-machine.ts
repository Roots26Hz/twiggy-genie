import type { OrderStatus } from "../db/schema";

export const LIFECYCLE = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const satisfies readonly OrderStatus[];

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isCancellable(status: OrderStatus): boolean {
  return canTransition(status, "CANCELLED");
}

export function isFinal(status: OrderStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

/** Simulated seconds after placement at which each status begins. */
const BASE_SCHEDULE: Record<(typeof LIFECYCLE)[number], number> = {
  PLACED: 0,
  ACCEPTED: 20,
  PREPARING: 60,
  OUT_FOR_DELIVERY: 150,
  DELIVERED: 300,
};

export function simulatorSpeed(): number {
  const speed = Number(process.env.ORDER_SIM_SPEED ?? 1);
  return Number.isFinite(speed) && speed > 0 ? speed : 1;
}

export interface Transition {
  from: OrderStatus;
  to: OrderStatus;
  at: Date;
}

/**
 * The simulator. Status is a function of elapsed time, so it needs no background
 * worker: every read calls this and saves the transitions that have come due.
 * Steps are returned one by one so no state is ever skipped.
 */
export function dueTransitions(
  order: { status: OrderStatus; placedAt: Date },
  now: Date,
  speed = simulatorSpeed(),
): Transition[] {
  const due: Transition[] = [];
  let status = order.status;
  for (;;) {
    const index = LIFECYCLE.indexOf(status as (typeof LIFECYCLE)[number]);
    const next = index === -1 ? undefined : LIFECYCLE[index + 1];
    if (!next) return due;
    const at = new Date(order.placedAt.getTime() + (BASE_SCHEDULE[next] * 1000) / speed);
    if (at > now) return due;
    due.push({ from: status, to: next, at });
    status = next;
  }
}

export function nextUpdateAt(
  order: { status: OrderStatus; placedAt: Date },
  speed = simulatorSpeed(),
): Date | null {
  const index = LIFECYCLE.indexOf(order.status as (typeof LIFECYCLE)[number]);
  const next = index === -1 ? undefined : LIFECYCLE[index + 1];
  return next ? new Date(order.placedAt.getTime() + (BASE_SCHEDULE[next] * 1000) / speed) : null;
}
