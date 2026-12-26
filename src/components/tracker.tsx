"use client";

import { Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { clock, STATUS_LABEL } from "@/lib/format";
import type { Order, OrderStatus } from "@/lib/types";

const STAGES: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

/** Live order status over server-sent events. The browser reconnects by itself. */
export function useLiveOrder(initial: Order) {
  const [order, setOrder] = useState(initial);
  useEffect(() => {
    if (order.is_final) return;
    const source = new EventSource(`/api/orders/${order.order_id}/stream`);
    source.addEventListener("status", (event) => {
      const next = JSON.parse((event as MessageEvent<string>).data) as Order;
      setOrder(next);
      if (next.is_final) source.close();
    });
    return () => source.close();
  }, [order.order_id, order.is_final]);
  return [order, setOrder] as const;
}

export function Tracker({ initial, compact }: { initial: Order; compact?: boolean }) {
  const [order, setOrder] = useLiveOrder(initial);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const router = useRouter();
  const cancelled = order.status === "CANCELLED";
  const reached = new Map(order.history.map((h) => [h.status, h.at]));
  const current = STAGES.indexOf(order.status);
  const stages = cancelled ? [...STAGES.filter((s) => reached.has(s)), "CANCELLED" as const] : STAGES;

  async function cancel() {
    setCancelling(true);
    setProblem(null);
    try {
      setOrder(await api<Order>(`/api/orders/${order.order_id}/cancel`, { method: "POST" }));
      router.refresh();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Could not cancel. Try again.");
    } finally {
      setCancelling(false);
      setAsking(false);
    }
  }

  return (
    <div>
      <p className="sr-only" aria-live="polite">
        {STATUS_LABEL[order.status]}
      </p>
      <ol>
        {stages.map((stage, i) => {
          const at = reached.get(stage);
          const isLast = i === stages.length - 1;
          const isCurrent = cancelled ? isLast : i === current && !order.is_final;
          return (
            <li key={stage} aria-current={isCurrent ? "step" : undefined} className={`relative flex gap-3 ${isLast ? "" : compact ? "pb-3" : "pb-6"}`}>
              {!isLast && (
                <span aria-hidden className={`absolute top-6 bottom-0 left-[11px] w-0.5 ${reached.has(stages[i + 1]!) ? "bg-ink" : "bg-rule"}`} />
              )}
              <span
                aria-hidden
                className={`grid size-6 shrink-0 place-items-center rounded-full ${
                  isCurrent ? "bg-marigold text-ink" : at ? "bg-ink text-paper" : "bg-surface ring-2 ring-rule ring-inset"
                }`}
              >
                {at && (stage === "CANCELLED" ? <X className="size-3.5" strokeWidth={2.5} /> : <Check className="size-3.5" strokeWidth={2.5} />)}
              </span>
              <span className={`flex-1 text-sm leading-6 ${at ? "" : "text-muted"} ${isCurrent ? "font-semibold" : ""}`}>{STATUS_LABEL[stage]}</span>
              {at && <time className="text-sm leading-6 text-muted tabular-nums" dateTime={at} suppressHydrationWarning>{clock(at)}</time>}
            </li>
          );
        })}
      </ol>
      {problem && (
        <p role="alert" className="mt-4 rounded-lg bg-error-soft p-3 text-sm">
          {problem}
        </p>
      )}
      {!compact && order.can_cancel && (
        <div className="mt-6 border-t border-rule pt-4">
          {asking ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm font-semibold">Cancel this order?</p>
              <button type="button" className="btn btn-primary" disabled={cancelling} onClick={cancel}>
                {cancelling ? "Cancelling" : "Yes, cancel"}
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>
                Keep it
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-quiet" onClick={() => setAsking(true)}>
              Cancel order
            </button>
          )}
          <p className="mt-2 text-sm text-muted">You can cancel until the kitchen starts cooking.</p>
        </div>
      )}
    </div>
  );
}
