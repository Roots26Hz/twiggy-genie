import Image from "next/image";
import { dishSlug } from "@/lib/format";
import type { DishView } from "@/lib/types";

/** The green, amber and maroon square mark printed on Indian menus and packets. */
export function VegMark({ type }: { type: DishView["veg_type"] }) {
  const tone = { veg: "text-veg", egg: "text-egg", nonveg: "text-nonveg" }[type];
  const label = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" }[type];
  return (
    <svg viewBox="0 0 16 16" role="img" aria-label={label} className={`size-4 shrink-0 ${tone}`}>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {type === "nonveg" ? <path d="M8 4.5 12 11.5H4z" fill="currentColor" /> : <circle cx="8" cy="8" r="3.4" fill="currentColor" />}
    </svg>
  );
}

/** `large` is a tall crop for full-height panels. Only Masala Dosa and Veg Thali have one. */
export function DishPhoto({ name, className = "", eager, large }: { name: string; className?: string; eager?: boolean; large?: boolean }) {
  return (
    <Image
      src={`/dishes/${dishSlug(name)}${large ? "-large" : ""}.webp`}
      alt=""
      width={large ? 1200 : 640}
      height={large ? 1500 : 480}
      unoptimized
      loading={eager ? "eager" : "lazy"}
      className={`bg-well object-cover ${className}`}
    />
  );
}

export const spiceWord = (level: number) => ["Not spicy", "Very mild", "Mild", "Medium spicy", "Spicy", "Very spicy"][level] ?? "";
