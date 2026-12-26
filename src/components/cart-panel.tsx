"use client";

import { Basket } from "@lucasmarkes/hairline/react";
import { rupees } from "@/lib/format";
import { CartProblem, Stepper } from "./add-button";
import { useCart } from "./cart-context";
import { DishPhoto } from "./dish-bits";

export function CartPanel({ onReview, reviewing, showProblem = true }: { onReview: () => void; reviewing?: boolean; showProblem?: boolean }) {
  const { cart, clear, busy } = useCart();
  const over = !cart.budget.within;
  return (
    <section aria-label="Your cart" className="flex h-full min-h-0 flex-col">
      <div className="flex items-baseline justify-between px-5 pt-5 pb-3">
        <h2 className="text-xl">Your cart</h2>
        {cart.items.length > 0 && (
          <button type="button" className="link text-sm text-muted" onClick={clear} disabled={busy !== null}>
            Empty it
          </button>
        )}
      </div>
      {showProblem && <CartProblem className="mx-5 mb-3" />}
      {cart.items.length === 0 ? (
        <div className="px-5 pb-6 text-sm text-muted">
          <Basket theme="light" className="hairline mt-2 mb-4 max-w-56" aria-label="An empty wire basket" />
          <p className="max-w-[34ch]">Nothing here yet. Ask Genie for something, or add a dish yourself.</p>
        </div>
      ) : (
        <>
          <p className="px-5 text-sm text-muted">From {cart.restaurant?.name}</p>
          <ul className="min-h-0 flex-1 divide-y divide-rule overflow-y-auto px-5">
            {cart.items.map((i) => (
              <li key={i.dish_id} className="flex items-center gap-3 py-3">
                <DishPhoto name={i.name} className="size-11 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug font-semibold">{i.name}</p>
                  <p className="text-sm text-muted tabular-nums">{rupees(i.line_total)}</p>
                </div>
                <Stepper dishId={i.dish_id} name={i.name} quantity={i.quantity} />
              </li>
            ))}
          </ul>
          <div className="border-t border-rule px-5 pt-4 pb-5">
            <p className="flex items-baseline justify-between">
              <span className="font-semibold">Total</span>
              <span className="font-display text-2xl tabular-nums">{rupees(cart.total)}</span>
            </p>
            {cart.budget.limit !== null && (
              <p className={`mt-1 text-sm ${over ? "font-semibold text-accent-deep" : "text-muted"}`}>
                {over
                  ? `${rupees(cart.total - cart.budget.limit)} over your ${rupees(cart.budget.limit)} ${cart.budget.source === "order" ? "limit" : "usual budget"}`
                  : `${rupees(cart.budget.limit - cart.total)} left of your ${rupees(cart.budget.limit)} ${cart.budget.source === "order" ? "limit" : "usual budget"}`}
              </p>
            )}
            <button type="button" className="btn btn-primary mt-4 w-full" onClick={onReview} disabled={reviewing || busy !== null}>
              Review order
            </button>
            <p className="mt-2 text-center text-sm text-muted">You confirm on the next step</p>
          </div>
        </>
      )}
    </section>
  );
}
