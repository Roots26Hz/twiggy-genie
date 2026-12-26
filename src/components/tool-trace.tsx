"use client";

import type { DynamicToolUIPart } from "ai";
import { ChevronRight, ListChecks, MapPin, ReceiptText, Search, ShoppingBasket, UtensilsCrossed, X } from "lucide-react";
import { useState } from "react";
import { rupees } from "@/lib/format";

// Row and fold behaviour adapted from "AI Tool Calls" by Kokonut UI (MIT), via 21st.dev.

type Call = DynamicToolUIPart;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tool payloads are validated on the server
type Loose = any;

const ICON = {
  search_restaurants: Search,
  get_menu: UtensilsCrossed,
  add_to_cart: ShoppingBasket,
  view_cart: ShoppingBasket,
  preview_order: ReceiptText,
  place_order: ListChecks,
  track_order: MapPin,
  cancel_order: X,
} as const;

function label(call: Call): [running: string, done: string] {
  const input = (call.input ?? {}) as Loose;
  switch (call.toolName) {
    case "search_restaurants":
      return ["Searching restaurants", "Searched restaurants"];
    case "get_menu":
      return ["Reading the menu", "Read the menu"];
    case "add_to_cart":
      return input.quantity === 0 && input.mode === "set" ? ["Removing a dish", "Removed a dish"] : ["Updating the cart", "Updated the cart"];
    case "view_cart":
      return ["Checking the cart", "Checked the cart"];
    case "preview_order":
      return ["Preparing the bill", "Prepared the bill"];
    case "place_order":
      return ["Placing the order", "Sent the order"];
    case "track_order":
      return ["Checking the order", "Checked the order"];
    case "cancel_order":
      return ["Cancelling the order", "Cancelled the order"];
    default:
      return [call.toolName, call.toolName];
  }
}

function outcome(call: Call): string {
  const o = call.output as Loose;
  if (call.state !== "output-available" || !o) return "";
  if (o.error) return "Refused";
  switch (call.toolName) {
    case "search_restaurants":
      return `${o.total_restaurants} found`;
    case "get_menu":
      return `${o.dishes.length} dishes suit you`;
    case "add_to_cart":
    case "view_cart":
    case "preview_order":
      return rupees(o.total);
    case "place_order":
      return o.status === "placed" ? "Placed" : "Needs a second yes";
    default:
      return "";
  }
}

const FILTERS: [key: string, text: (v: Loose) => string][] = [
  ["query", (v) => `"${v}"`],
  ["cuisine", (v) => v],
  ["veg_only", () => "vegetarian"],
  ["max_price", (v) => `up to ${rupees(v)}`],
  ["max_eta_minutes", (v) => `within ${v} min`],
  ["min_spice", (v) => `spice ${v} or more`],
  ["max_spice", (v) => `spice ${v} or less`],
  ["min_rating", (v) => `rated ${v} or more`],
  ["quantity", (v) => `quantity ${v}`],
  ["max_total", (v) => (v === null ? "" : `limit ${rupees(v)}`)],
  ["avoid_allergens", (v) => `avoiding ${v.join(", ").replaceAll("_", " ")}`],
];

export function ToolTrace({ calls }: { calls: Call[] }) {
  const running = calls.find((c) => c.state !== "output-available" && c.state !== "output-error");
  const [open, setOpen] = useState(false);
  const refused = calls.filter((c) => (c.output as Loose)?.error || c.state === "output-error").length;
  const summary = running
    ? label(running)[0]
    : `${calls.length === 1 ? label(calls[0]!)[1] : `Took ${calls.length} steps`}${refused ? `, ${refused} refused` : ""}`;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-8 items-center gap-1.5 rounded-md text-sm text-muted hover:text-ink">
        <span className="flex" aria-hidden>
          {calls.slice(0, 4).map((c, i) => {
            const Icon = ICON[c.toolName as keyof typeof ICON] ?? ListChecks;
            return (
              <span key={c.toolCallId} className={`grid size-6 place-items-center rounded-full bg-surface ring-1 ring-rule ${i ? "-ml-1.5" : ""}`}>
                <Icon className="size-3.5" strokeWidth={1.75} />
              </span>
            );
          })}
        </span>
        <span aria-live="polite">{summary}</span>
        <ChevronRight aria-hidden className={`size-4 transition-transform duration-150 ${open ? "rotate-90" : ""}`} strokeWidth={1.75} />
      </button>
      {open && (
        <ol className="enter mt-1 ml-3 border-l border-rule pl-4">
          {calls.map((c) => {
            const input = (c.input ?? {}) as Loose;
            const error = (c.output as Loose)?.error;
            const details = FILTERS.flatMap(([key, text]) => (input[key] === undefined ? [] : [text(input[key])])).filter(Boolean);
            return (
              <li key={c.toolCallId} className="py-1.5 text-sm">
                <p className="flex justify-between gap-4">
                  <span>{label(c)[1]}</span>
                  <span className={`shrink-0 tabular-nums ${error ? "font-semibold text-accent-deep" : "text-muted"}`}>{outcome(c)}</span>
                </p>
                {details.length > 0 && <p className="text-muted">{details.join(", ")}</p>}
                {error && <p className="text-muted">{error.message}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
