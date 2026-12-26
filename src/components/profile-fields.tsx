"use client";

import { useState } from "react";
import { allergenName, sentence } from "@/lib/format";

export const DIETS = [
  { value: "veg", label: "Vegetarian" },
  { value: "eggetarian", label: "Vegetarian plus egg" },
  { value: "jain", label: "Jain" },
  { value: "nonveg", label: "Everything" },
] as const;

export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;

export type FieldErrors = Record<string, string | undefined>;

export function Field({ label, name, error, hint, ...input }: { label: string; name: string; error?: string; hint?: string } & React.ComponentProps<"input">) {
  const described = [error && `${name}-error`, hint && `${name}-hint`].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      <input id={name} name={name} className="field" aria-invalid={Boolean(error)} aria-describedby={described} {...input} />
      {hint && (
        <p id={`${name}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${name}-error`} className="mt-1 text-sm font-medium text-accent-deep">
          {error}
        </p>
      )}
    </div>
  );
}

export function PlaceFields({ areas, city: initialCity, area, addressLine, errors }: { areas: Record<string, string[]>; city?: string; area?: string; addressLine?: string; errors: FieldErrors }) {
  const [city, setCity] = useState(initialCity ?? Object.keys(areas)[0]!);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor="city" className="mb-1.5 block text-sm font-semibold">
          City
        </label>
        <select id="city" name="city" className="field" value={city} onChange={(e) => setCity(e.target.value)}>
          {Object.keys(areas).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="area" className="mb-1.5 block text-sm font-semibold">
          Area
        </label>
        <select id="area" name="area" className="field" key={city} defaultValue={city === initialCity ? area : undefined}>
          {areas[city]!.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <Field label="Flat, building and street" name="addressLine" autoComplete="street-address" defaultValue={addressLine} error={errors.addressLine} required />
      </div>
    </div>
  );
}

export function FoodFields({ diet = "veg", allergens = [], other = "", budget, errors }: { diet?: string; allergens?: string[]; other?: string; budget?: number | null; errors: FieldErrors }) {
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">What do you eat?</legend>
        <div className="flex flex-wrap gap-2">
          {DIETS.map((d) => (
            <label key={d.value} className="chip cursor-pointer">
              <input type="radio" name="diet" value={d.value} defaultChecked={d.value === diet} className="sr-only" />
              {d.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Any allergies?</legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <label key={a} className="chip cursor-pointer">
              <input type="checkbox" name="allergens" value={a} defaultChecked={allergens.includes(a)} className="sr-only" />
              {sentence(allergenName(a))}
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted">Dishes with these never reach your cart.</p>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Other allergies (optional)" name="other" placeholder="sesame, mustard" defaultValue={other} hint="Restaurants here do not list these, so we ask before adding anything." error={errors.allergens} />
        <Field label="Usual budget per order (optional)" name="budget" type="number" inputMode="numeric" min={50} max={100000} placeholder="500" defaultValue={budget ?? undefined} hint="In rupees. We warn you above it." error={errors.budget} />
      </div>
    </div>
  );
}

/** Turns the shared fields into the shape the API expects. */
export function readFood(form: FormData) {
  const other = String(form.get("other") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const budget = Number(form.get("budget"));
  return {
    diet: String(form.get("diet")),
    allergens: [...form.getAll("allergens").map(String), ...other],
    budget: budget > 0 ? Math.round(budget) : null,
  };
}
export const readPlace = (form: FormData) => ({
  city: String(form.get("city")),
  area: String(form.get("area")),
  addressLine: String(form.get("addressLine")),
});
