import { allergenName, rupees } from "@/lib/format";
import type { DishView } from "@/lib/types";
import { AddButton } from "./add-button";
import { DishPhoto, spiceWord, VegMark } from "./dish-bits";

export function DishRow({ dish, restaurant, disabled }: { dish: DishView; restaurant?: string; disabled?: boolean }) {
  return (
    <li className="flex items-center gap-3 py-3">
      <DishPhoto name={dish.name} className="size-16 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1">
        <p className="flex items-start gap-2 font-semibold leading-snug">
          <span className="mt-0.5">
            <VegMark type={dish.veg_type} />
          </span>
          <span className="min-w-0">{dish.name}</span>
        </p>
        {restaurant && <p className="truncate text-sm text-muted">{restaurant}</p>}
        <p className="flex flex-wrap gap-x-3 text-sm text-muted">
          <span className="font-semibold text-ink tabular-nums">{rupees(dish.price)}</span>
          {dish.eta_minutes !== null && <span className="tabular-nums">{dish.eta_minutes} min</span>}
          <span>{spiceWord(dish.spice_level)}</span>
          {dish.allergens.length > 0 && <span>Has {dish.allergens.map(allergenName).join(", ")}</span>}
          {dish.times_ordered > 0 && <span>Ordered before</span>}
        </p>
      </div>
      <AddButton dishId={dish.dish_id} name={dish.name} disabled={disabled} />
    </li>
  );
}
