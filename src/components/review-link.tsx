"use client";

import { useRouter } from "next/navigation";
import { rupees } from "@/lib/format";
import { useCart } from "./cart-context";
import { CartPanel } from "./cart-panel";

/** The cart outside the chat. Reviewing always happens with Genie, where the yes is given. */
export function CartAside() {
  const router = useRouter();
  const { cart } = useCart();
  const review = () => router.push("/genie?review=1");
  return (
    <>
      <aside className="top-24 hidden self-start rounded-xl bg-surface ring-1 ring-rule lg:sticky lg:block lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto">
        <CartPanel showProblem={false} onReview={review} />
      </aside>
      {cart.item_count > 0 && (
        <button type="button" onClick={review} className="fixed inset-x-0 bottom-0 z-10 flex min-h-14 items-center justify-between bg-ink px-5 font-semibold text-paper lg:hidden">
          <span>Review order</span>
          <span className="tabular-nums">
            {cart.item_count} {cart.item_count === 1 ? "item" : "items"}, {rupees(cart.total)}
          </span>
        </button>
      )}
    </>
  );
}
