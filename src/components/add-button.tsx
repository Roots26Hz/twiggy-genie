"use client";

import { Minus, Plus } from "lucide-react";
import { useCart } from "./cart-context";

/** "Add" until the dish is in the cart, then a stepper. */
export function AddButton({ dishId, name, disabled }: { dishId: string; name: string; disabled?: boolean }) {
  const { cart, change, busy } = useCart();
  const quantity = cart.items.find((i) => i.dish_id === dishId)?.quantity ?? 0;
  const working = busy === dishId;
  if (!quantity) {
    return (
      <button type="button" className="btn btn-quiet px-4" disabled={disabled || working} onClick={() => change(dishId, 1)} aria-label={`Add ${name} to cart`}>
        {working ? "Adding" : "Add"}
      </button>
    );
  }
  return <Stepper dishId={dishId} name={name} quantity={quantity} />;
}

export function Stepper({ dishId, name, quantity }: { dishId: string; name: string; quantity: number }) {
  const { change, busy } = useCart();
  const step = "grid size-9 place-items-center rounded-full transition-colors hover:bg-well disabled:opacity-50";
  return (
    <div className="flex shrink-0 items-center rounded-full bg-surface ring-1 ring-rule-strong ring-inset" role="group" aria-label={`Quantity of ${name}`}>
      <button type="button" className={step} disabled={busy === dishId} onClick={() => change(dishId, quantity - 1, "set")} aria-label={quantity === 1 ? `Remove ${name}` : `One fewer ${name}`}>
        <Minus className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
      <span className="min-w-5 text-center text-sm font-semibold tabular-nums" aria-live="polite">
        {quantity}
      </span>
      <button type="button" className={step} disabled={busy === dishId} onClick={() => change(dishId, quantity + 1, "set")} aria-label={`One more ${name}`}>
        <Plus className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}

/** Why the last cart change was refused, with a way forward when there is one. */
export function CartProblem({ className = "" }: { className?: string }) {
  const { problem, dismiss, change } = useCart();
  if (!problem) return null;
  return (
    <div role="alert" className={`enter rounded-lg bg-error-soft p-3 text-sm ${className}`}>
      <p>{problem.message}</p>
      <div className="mt-2 flex gap-4 font-semibold">
        {problem.code === "CART_HAS_OTHER_RESTAURANT" && problem.dishId && (
          <button type="button" className="link" onClick={() => change(problem.dishId!, 1, "add", true)}>
            Empty the cart and add this
          </button>
        )}
        <button type="button" className="link" onClick={dismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
