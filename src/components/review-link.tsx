"use client";

import { useRouter } from "next/navigation";
import { CartPanel } from "./cart-panel";

/** The cart outside the chat. Reviewing always happens with Genie, where the yes is given. */
export function CartAside() {
  const router = useRouter();
  return (
    <aside className="top-24 self-start rounded-xl bg-surface ring-1 ring-rule lg:sticky lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto">
      <CartPanel showProblem={false} onReview={() => router.push("/genie?review=1")} />
    </aside>
  );
}
