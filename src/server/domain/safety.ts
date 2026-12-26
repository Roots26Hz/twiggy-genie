import type { Diet, Dish } from "../db/schema";

/** The only allergens the dataset records. Anything else cannot be verified. */
export const ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ALLERGEN_LABELS: Record<Allergen, string> = {
  dairy: "dairy",
  gluten: "gluten",
  soy: "soy",
  peanut: "peanuts",
  tree_nut: "tree nuts",
  egg: "egg",
  shellfish: "shellfish",
};

/** Everyday, Hindi and Hinglish words for each allergen. "nuts" alone means both kinds. */
const SYNONYMS: Record<string, Allergen[]> = {
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], doodh: ["dairy"], cheese: ["dairy"],
  butter: ["dairy"], ghee: ["dairy"], curd: ["dairy"], dahi: ["dairy"], yogurt: ["dairy"],
  yoghurt: ["dairy"], cream: ["dairy"], malai: ["dairy"], paneer: ["dairy"], casein: ["dairy"], whey: ["dairy"],
  gluten: ["gluten"], wheat: ["gluten"], gehu: ["gluten"], maida: ["gluten"], atta: ["gluten"],
  barley: ["gluten"], rye: ["gluten"], sooji: ["gluten"], suji: ["gluten"], rava: ["gluten"], semolina: ["gluten"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], tofu: ["soy"],
  peanut: ["peanut"], groundnut: ["peanut"], moongphali: ["peanut"], mungfali: ["peanut"], singdana: ["peanut"],
  tree_nut: ["tree_nut"], treenut: ["tree_nut"], cashew: ["tree_nut"], kaju: ["tree_nut"],
  almond: ["tree_nut"], badam: ["tree_nut"], walnut: ["tree_nut"], akhrot: ["tree_nut"],
  pistachio: ["tree_nut"], pista: ["tree_nut"], hazelnut: ["tree_nut"], pecan: ["tree_nut"], macadamia: ["tree_nut"],
  nut: ["peanut", "tree_nut"],
  egg: ["egg"], anda: ["egg"], ande: ["egg"], albumen: ["egg"],
  shellfish: ["shellfish"], shell_fish: ["shellfish"], prawn: ["shellfish"], shrimp: ["shellfish"],
  jhinga: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"], crustacean: ["shellfish"], seafood: ["shellfish"],
};

const NOTHING = new Set(["", "none", "no", "nil", "na", "n/a", "nothing"]);

function singular(word: string): string {
  if (SYNONYMS[word]) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  return word.endsWith("s") ? word.slice(0, -1) : word;
}

/** Splits user-supplied allergy words into those we can check and those we cannot. */
export function normalizeAllergens(input: readonly string[]): {
  tracked: Allergen[];
  untracked: string[];
} {
  const tracked = new Set<Allergen>();
  const untracked = new Set<string>();
  for (const raw of input.flatMap((s) => s.split(/[,;/]| and /i))) {
    const cleaned = raw.trim().toLowerCase().replace(/\s*(allergy|allergies|allergen)$/, "");
    if (NOTHING.has(cleaned)) continue;
    const key = singular(cleaned.replace(/[\s-]+/g, "_"));
    const known = SYNONYMS[key];
    if (known) known.forEach((a) => tracked.add(a));
    else untracked.add(cleaned.slice(0, 40));
  }
  return { tracked: [...tracked].sort(), untracked: [...untracked].sort() };
}

/** Dishes and ingredients: "no paneer" is a menu preference, not a dairy allergy. */
const INGREDIENT_WORDS = new Set([
  "paneer", "cheese", "butter", "ghee", "curd", "dahi", "yogurt", "yoghurt", "cream", "malai",
  "tofu", "rava", "sooji", "suji", "semolina", "maida", "atta",
]);
const plural = (words: string[]) => `(?:${words.join("|")})(?:s|es)?`;
const ALL_WORDS = Object.keys(SYNONYMS);
const AVOID_WORDS = ALL_WORDS.filter((w) => !INGREDIENT_WORDS.has(w));
const LIST = (words: string[]) => `(?:any )?${plural(words)}(?:(?: (?:and|or|aur|ya))? ${plural(words)})*`;
const ALLERGY_PATTERNS = [
  new RegExp(` (?:allergic|allergy|intolerant|allergies)(?: (?:to|hai|from|se))? (${LIST(ALL_WORDS)}) `, "gu"),
  new RegExp(` (?:no|without|avoid|avoiding|minus|exclude|excluding|bina|zero) (${LIST(AVOID_WORDS)}) `, "gu"),
  new RegExp(` (${LIST(ALL_WORDS)}) (?:se |ki |ka |ke )?(?:free|allergy|allergic|intolerant|intolerance) `, "gu"),
  new RegExp(` (${LIST(AVOID_WORDS)}) (?:nahi|nahin|mat|na ho|ke bina|bina) `, "gu"),
];

/** Finds "no peanuts", "allergic to soy", "without dairy", "peanut nahi", "gluten free" in chat text. */
export function extractAllergensFromText(text: string): Allergen[] {
  const t = ` ${text
    .toLowerCase()
    .replace(/tree[\s-]nut/g, "tree_nut")
    // A sentence break ends a list: "no nuts. egg biryani please" names one allergen.
    .replace(/[.;!?\n]/g, " | ")
    .replace(/[^\p{L}\p{M}\p{N}_|]+/gu, " ")
    .trim()} `;
  const found = new Set<Allergen>();
  for (const pattern of ALLERGY_PATTERNS) {
    for (const match of t.matchAll(pattern)) {
      for (const word of match[1]!.split(" ")) {
        const base = SYNONYMS[word] ? word : word.replace(/e?s$/, "");
        SYNONYMS[base]?.forEach((a) => found.add(a));
      }
    }
  }
  return [...found].sort();
}

export interface SafetyProfile {
  diet: Diet;
  allergens: readonly string[];
  /** Named by the user but absent from the dataset. */
  untracked: readonly string[];
  /** Untracked allergens the user has explicitly accepted as unverifiable. */
  acceptedUntracked: readonly string[];
}

export type BlockReason =
  | { kind: "allergen"; allergens: string[] }
  | { kind: "allergen_unknown" }
  | { kind: "diet"; diet: Diet; vegType: Dish["vegType"] };

type SafetyDish = Pick<Dish, "name" | "vegType" | "jainFriendly" | "allergens">;

export function dietAllows(diet: Diet, dish: Pick<Dish, "vegType" | "jainFriendly">): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.vegType !== "nonveg";
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
  }
}

/**
 * The single hard rule for "may this user eat this dish". Used by search, menus,
 * cart changes, previews and order placement, so no path can skip it.
 */
export function blockReason(profile: SafetyProfile, dish: SafetyDish): BlockReason | null {
  const avoiding = profile.allergens.length > 0 || profile.untracked.length > 0;
  if (dish.allergens === null) {
    if (avoiding) return { kind: "allergen_unknown" };
  } else {
    const hits = dish.allergens.filter((a) => profile.allergens.includes(a));
    if (hits.length) return { kind: "allergen", allergens: hits };
  }
  // The dataset does not tag e.g. fish, but a dish called "Fish Fry" plainly contains it.
  const name = dish.name.toLowerCase();
  const named = profile.untracked.filter((u) => name.includes(u.replace(/s$/, "")));
  if (named.length) return { kind: "allergen", allergens: named };
  if (!dietAllows(profile.diet, dish)) {
    return { kind: "diet", diet: profile.diet, vegType: dish.vegType };
  }
  return null;
}

export function pendingUntracked(profile: SafetyProfile): string[] {
  return profile.untracked.filter((u) => !profile.acceptedUntracked.includes(u));
}

const DIET_LABELS: Record<Diet, string> = {
  veg: "vegetarian",
  jain: "Jain",
  eggetarian: "eggetarian",
  nonveg: "non-vegetarian",
};

export function allergenLabel(allergen: string): string {
  return ALLERGEN_LABELS[allergen as Allergen] ?? allergen;
}

export function describeBlock(reason: BlockReason): string {
  switch (reason.kind) {
    case "allergen":
      return `contains ${reason.allergens.map(allergenLabel).join(" and ")}`;
    case "allergen_unknown":
      return "has no allergen information";
    case "diet":
      return `does not fit a ${DIET_LABELS[reason.diet]} diet`;
  }
}
