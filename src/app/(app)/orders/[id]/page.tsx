import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Bill } from "@/components/bill";
import { Tracker } from "@/components/tracker";
import { dayAndTime } from "@/lib/format";
import type { Order } from "@/lib/types";
import { getDb } from "@/server/db/client";
import { DomainError } from "@/server/domain/errors";
import { trackOrder } from "@/server/domain/orders";
import { currentUser } from "@/server/http/api";

export const metadata: Metadata = { title: "Track order" };

export default async function OrderPage({ params }: PageProps<"/orders/[id]">) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const order = (await trackOrder(await getDb(), user, id.toUpperCase()).catch((error: unknown) => {
    if (error instanceof DomainError && error.code === "NOT_FOUND") notFound();
    throw error;
  })) as Order;
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Link href="/orders" className="link text-sm text-muted">All orders</Link>
      <h1 className="mt-4 text-3xl">{order.restaurant.name}</h1>
      <p className="mt-2 text-muted">Order {order.order_id}, placed {dayAndTime(order.placed_at)}</p>
      <div className="mt-10 grid gap-12 md:grid-cols-2">
        <Tracker initial={order} />
        <Bill data={{ restaurant: order.restaurant.name, items: order.items, total: order.total, address: order.delivery_address, eta: order.is_final ? undefined : order.eta_minutes }} />
      </div>
      <p className="mt-12 text-sm text-muted">Tracking is simulated and runs faster than a real delivery.</p>
    </main>
  );
}
