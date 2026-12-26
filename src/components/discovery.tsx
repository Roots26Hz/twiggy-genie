"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { RestaurantResult, SearchResult } from "@/lib/types";
import { DishRow } from "./dish-row";

const CUISINES = ["North Indian", "South Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Seafood", "Desserts"];

export function Discovery({ nearby, found, onBrowse }: { nearby: SearchResult; found: SearchResult | null; onBrowse: () => void }) {
  const [cuisine, setCuisine] = useState<string | null>(null);
  const [browsed, setBrowsed] = useState<SearchResult | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [message, setMessage] = useState("");
  const shown = found ?? browsed ?? nearby;

  async function pick(next: string | null) {
    onBrowse();
    setCuisine(next);
    if (!next) {
      setBrowsed(null);
      setState("idle");
      return;
    }
    setState("loading");
    try {
      setBrowsed(await api<SearchResult>(`/api/restaurants?${new URLSearchParams({ cuisine: next, limit: "8", sort: "rating" })}`));
      setState("idle");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "Could not load restaurants.");
      setState("error");
    }
  }

  return (
    <section aria-label="Dishes and restaurants" className="flex h-full min-h-0 flex-col">
      <div className="px-4 pt-5 sm:px-6">
        <h2 className="text-xl">{found ? "What Genie found" : `Good near you in ${nearby.user.city}`}</h2>
        <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6" role="group" aria-label="Cuisine">
          <button type="button" className="chip" aria-pressed={!found && !cuisine} onClick={() => pick(null)}>
            Top rated
          </button>
          {CUISINES.map((c) => (
            <button key={c} type="button" className="chip" aria-pressed={!found && cuisine === c} onClick={() => pick(c)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6">
        {state === "loading" ? (
          <div role="status" aria-label="Loading restaurants" className="space-y-4 pt-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex gap-3">
                <div className="skeleton size-16" />
                <div className="flex-1 space-y-2 pt-1">
                  <div className="skeleton h-4 w-2/3" />
                  <div className="skeleton h-4 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : state === "error" ? (
          <div role="alert" className="rounded-lg bg-error-soft p-4 text-sm">
            <p>{message}</p>
            <button type="button" className="link mt-2 font-semibold" onClick={() => pick(cuisine)}>
              Try again
            </button>
          </div>
        ) : shown.restaurants.length === 0 ? (
          <div className="pt-2 text-ink-2">
            <p className="max-w-[44ch]">{shown.notes[0] ?? "Nothing here matches your diet and allergies right now."}</p>
          </div>
        ) : (
          <div className="space-y-6">
            {shown.restaurants.map((r) => (
              <RestaurantBlock key={r.restaurant_id} restaurant={r} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function RestaurantBlock({ restaurant: r }: { restaurant: RestaurantResult }) {
  return (
    <article>
      <div className="flex items-baseline justify-between gap-4 border-b border-rule pb-2">
        <h3 className="min-w-0 text-lg font-semibold">
          <Link href={`/restaurants/${r.restaurant_id}`} className="hover:text-accent-deep">
            {r.name}
          </Link>
        </h3>
        <p className="shrink-0 text-sm text-muted tabular-nums">
          {r.rating.toFixed(1)} rating, {r.eta_minutes} min
        </p>
      </div>
      <ul className="divide-y divide-rule">
        {r.dishes.slice(0, 3).map((d) => (
          <DishRow key={d.dish_id} dish={d} />
        ))}
      </ul>
    </article>
  );
}
