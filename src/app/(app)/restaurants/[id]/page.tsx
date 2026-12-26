import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CartProblem } from "@/components/add-button";
import { DishRow } from "@/components/dish-row";
import { CartAside } from "@/components/review-link";
import { getDb } from "@/server/db/client";
import { getMenu } from "@/server/domain/search";
import { DomainError } from "@/server/domain/errors";
import { currentUser } from "@/server/http/api";

export const metadata: Metadata = { title: "Menu" };

export default async function MenuPage({ params }: PageProps<"/restaurants/[id]">) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const menu = await getMenu(await getDb(), user, id.toUpperCase()).catch((error: unknown) => {
    if (error instanceof DomainError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  const { restaurant: r, dishes, excluded } = menu;
  const unavailable = !r.is_open || !r.delivers_to_user;
  return (
    <main className="mx-auto grid max-w-6xl gap-x-12 gap-y-10 px-4 pt-10 pb-24 sm:px-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        <h1 className="text-3xl">{r.name}</h1>
        <p className="mt-2 text-ink-2">{r.cuisine}, rated {r.rating.toFixed(1)}. Open {r.open_hours}.</p>
        {r.description && <p className="mt-2 max-w-[60ch] text-muted">{r.description}</p>}
        {unavailable && (
          <p className="mt-6 rounded-lg bg-marigold-soft p-4 font-medium">
            {r.is_open ? `This restaurant delivers in ${r.city}, not ${user.city}.` : "Closed right now. You can look, but not order."}
          </p>
        )}
        <CartProblem className="sticky top-28 z-10 mt-6 sm:top-20" />
        <h2 className="mt-10 text-xl">Dishes that suit you</h2>
        {dishes.length ? (
          <ul className="mt-2 divide-y divide-rule">
            {dishes.map((d) => <DishRow key={d.dish_id} dish={d} disabled={unavailable} />)}
          </ul>
        ) : (
          <p className="mt-2 text-muted">Nothing here fits your diet and allergies.</p>
        )}
        {excluded.length > 0 && (
          <details className="mt-10 border-t border-rule pt-4">
            <summary className="font-semibold">Left out for you: {excluded.length} {excluded.length === 1 ? "dish" : "dishes"}</summary>
            <ul className="mt-3 space-y-1.5 text-sm text-muted">
              {excluded.map((d) => <li key={d.dish_id}>{d.reason}</li>)}
            </ul>
          </details>
        )}
      </div>
      <CartAside />
    </main>
  );
}
