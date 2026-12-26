import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { dayAndTime, rupees, STATUS_LABEL } from "@/lib/format";
import { getDb } from "@/server/db/client";
import { listOrders } from "@/server/domain/orders";
import { currentUser } from "@/server/http/api";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const orders = await listOrders(await getDb(), user, 50);
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl">Orders</h1>
      {orders.length === 0 ? (
        <div className="mt-8">
          <p className="text-ink-2">You have not ordered yet. When you do, you can follow it here.</p>
          <Link href="/genie" className="btn btn-primary mt-6">Ask Genie for something</Link>
        </div>
      ) : (
        <ul className="mt-6 divide-y divide-rule border-y border-rule">
          {orders.map((o) => (
            <li key={o.order_id}>
              <Link href={`/orders/${o.order_id}`} className="group grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 py-5">
                <span className="text-lg font-semibold group-hover:text-accent-deep">{o.restaurant.name}</span>
                <span className="text-lg tabular-nums">{rupees(o.total)}</span>
                <span className="truncate text-sm text-muted">{o.items.map((i) => `${i.quantity} ${i.name}`).join(", ")}</span>
                <span className={`text-right text-sm ${o.is_final ? "text-muted" : "font-semibold"}`}>{STATUS_LABEL[o.status]}</span>
                <span className="text-sm text-muted">{dayAndTime(o.placed_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
