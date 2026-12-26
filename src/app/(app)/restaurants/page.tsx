import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DishPhoto } from "@/components/dish-bits";
import { rupees } from "@/lib/format";
import { getDb } from "@/server/db/client";
import { searchRestaurants } from "@/server/domain/search";
import { currentUser } from "@/server/http/api";

export const metadata: Metadata = { title: "Restaurants" };

const CUISINES = ["North Indian", "South Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Seafood", "Desserts"];
const PAGE = 12;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.slice(0, 120) || undefined;
const positive = (v: string | undefined) => (v && Number(v) > 0 ? Number(v) : undefined);

export default async function RestaurantsPage({ searchParams }: PageProps<"/restaurants">) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const raw = await searchParams;
  const q = one(raw.q);
  const cuisine = CUISINES.find((c) => c === one(raw.cuisine));
  const price = positive(one(raw.price));
  const time = positive(one(raw.time));
  const sort = (["rating", "price", "eta"] as const).find((s) => s === one(raw.sort));
  const offset = Math.floor(positive(one(raw.from)) ?? 0);
  const result = await searchRestaurants(await getDb(), user, {
    query: q, cuisine, max_price: price, max_eta_minutes: time, sort: sort ?? (q ? "relevance" : "rating"), limit: PAGE, offset,
  });
  const link = (change: Record<string, string | undefined>) => {
    const params = Object.entries({ q, cuisine, price: price?.toString(), time: time?.toString(), sort, ...change }).filter((e): e is [string, string] => Boolean(e[1]));
    return `/restaurants?${new URLSearchParams(params)}`;
  };
  const filtered = Boolean(q || cuisine || price || time);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl">Restaurants in {user.city}</h1>
      <form action="/restaurants" className="mt-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] sm:items-end">
        {cuisine && <input type="hidden" name="cuisine" value={cuisine} />}
        <Labelled label="Dish or restaurant" id="q">
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Masala dosa" className="field" />
        </Labelled>
        <Labelled label="Price per dish" id="price">
          <select id="price" name="price" defaultValue={price ?? ""} className="field">
            <option value="">Any</option>
            {[150, 250, 400].map((p) => <option key={p} value={p}>Up to {rupees(p)}</option>)}
          </select>
        </Labelled>
        <Labelled label="Delivery time" id="time">
          <select id="time" name="time" defaultValue={time ?? ""} className="field">
            <option value="">Any</option>
            {[30, 45, 60].map((t) => <option key={t} value={t}>Within {t} min</option>)}
          </select>
        </Labelled>
        <Labelled label="Sort by" id="sort">
          <select id="sort" name="sort" defaultValue={sort ?? ""} className="field">
            <option value="">{q ? "Best match" : "Rating"}</option>
            {q && <option value="rating">Rating</option>}
            <option value="price">Price</option>
            <option value="eta">Delivery time</option>
          </select>
        </Labelled>
        <button className="btn btn-primary min-h-11">Search</button>
      </form>
      <nav aria-label="Cuisine" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:px-0">
        <Link href={link({ cuisine: undefined })} aria-current={!cuisine} className="chip">All</Link>
        {CUISINES.map((c) => (
          <Link key={c} href={link({ cuisine: c })} aria-current={cuisine === c} className="chip">{c}</Link>
        ))}
      </nav>

      {result.restaurants.length === 0 ? (
        <div className="mt-12 max-w-[56ch]">
          <p className="text-lg">{result.notes[0] ?? "Nothing matches."}</p>
          {filtered && <Link href="/restaurants" className="btn btn-quiet mt-4">Clear filters</Link>}
        </div>
      ) : (
        <>
          {result.notes.map((n) => <p key={n} className="mt-6 max-w-[70ch] text-sm text-muted">{n}</p>)}
          <ul className="mt-8 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {result.restaurants.map((r) => (
              <li key={r.restaurant_id} className="min-w-0">
                <Link href={`/restaurants/${r.restaurant_id}`} className="group block">
                  <DishPhoto name={r.dishes[0]!.name} className="aspect-[3/2] w-full rounded-xl" />
                  <span className="mt-3 flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-lg font-semibold group-hover:text-accent-deep">{r.name}</span>
                    <span className="shrink-0 text-sm tabular-nums">{r.eta_minutes} min</span>
                  </span>
                  <span className="flex items-baseline justify-between gap-3 text-sm text-muted">
                    <span>{r.cuisine}, rated {r.rating.toFixed(1)}</span>
                    <span className="shrink-0">{r.matching_dish_count} {r.matching_dish_count === 1 ? "dish" : "dishes"}{filtered ? " match" : " for you"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-12 flex items-center justify-between">
            <p className="text-sm text-muted">{offset + 1} to {offset + result.restaurants.length} of {result.total_restaurants}</p>
            <div className="flex gap-3">
              {offset > 0 && <Link className="btn btn-quiet" href={link({ from: String(Math.max(0, offset - PAGE)) })}>Previous</Link>}
              {result.next_offset !== null && <Link className="btn btn-quiet" href={link({ from: String(result.next_offset) })}>Next</Link>}
            </div>
          </div>
        </>
      )}
    </main>
  );
}

function Labelled({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      {children}
    </div>
  );
}
