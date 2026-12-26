"use client";

import { useState } from "react";
import { allergenName, sentence } from "@/lib/format";

export interface AllergenFact {
  allergen: string;
  hidden: number;
  examples: string[];
}

/** Real numbers from the menu data: what disappears when you name an allergy. */
export function AllergenDemo({ facts, total }: { facts: AllergenFact[]; total: number }) {
  const [picked, setPicked] = useState(facts[0]!.allergen);
  const fact = facts.find((f) => f.allergen === picked)!;
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Allergy">
        {facts.map((f) => (
          <button key={f.allergen} type="button" className="chip" aria-pressed={f.allergen === picked} onClick={() => setPicked(f.allergen)}>
            {sentence(allergenName(f.allergen))}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="mt-8">
        <p className="font-display text-7xl tabular-nums sm:text-8xl">{fact.hidden.toLocaleString("en-IN")}</p>
        <p className="mt-2 max-w-[36ch] text-lg">
          of {total.toLocaleString("en-IN")} dishes are off the table if you avoid {allergenName(fact.allergen)}
        </p>
        <p className="mt-4 max-w-[48ch] text-muted">Including {fact.examples.join(", ")}</p>
      </div>
    </div>
  );
}
