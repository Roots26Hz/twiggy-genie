import { extractAllergensFromText } from "../domain/safety";
import { queryTokens } from "../domain/search";

const NUMBER_WORDS: Record<string, number> = {
  one: 1, ek: 1, two: 2, do: 2, couple: 2, three: 3, teen: 3, four: 4, chaar: 4, char: 4,
  five: 5, paanch: 5, six: 6, chhe: 6, seven: 7, saat: 7, eight: 8, aath: 8, nine: 9, nau: 9, ten: 10, das: 10,
};
const NUM = `\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")}`;
const toNumber = (s: string) => NUMBER_WORDS[s] ?? Number(s);
const TIME_UNIT = "(?:min|mins|minute|minutes|km|hour|hours|hr)\\b";

const clean = (text: string) =>
  text.toLowerCase().replace(/(\d),(\d{3})\b/g, "$1$2").replace(/₹|\brs\.?|\binr\b|\brupees?\b|\brupaye?\b/g, " ").replace(/\s+/g, " ");

/** "under ₹300", "budget 500", "300 ke andar". Null means the user lifted the limit. */
export function extractMaxTotal(text: string): number | null | undefined {
  const t = clean(text);
  if (/\b(no|ignore|remove|forget|drop)\b.{0,12}\b(limit|budget)\b/.test(t)) return null;
  const before = new RegExp(
    `\\b(?:under|below|within|less than|upto|up to|at most|not more than|no more than|maximum|max|budget(?: is| of| to)?|limit(?: is| of| to)?)\\s*(\\d{2,6})(?!\\d|\\s*${TIME_UNIT})`,
  ).exec(t);
  const after = new RegExp(`\\b(\\d{2,6})\\s*(?!${TIME_UNIT})(?:ke andar|se kam|tak|ke neeche|max|or less)\\b`).exec(t);
  const value = before?.[1] ?? after?.[1];
  return value ? Number(value) : undefined;
}

export interface ParsedRequest {
  tokens: string[];
  quantity: number | null;
  maxTotal: number | null | undefined;
  maxEta?: number;
  minSpice?: number;
  maxSpice?: number;
  minRating?: number;
  vegOnly: boolean;
  avoid: string[];
  wantsOrder: boolean;
}

const NON_FOOD = new Set(
  ("spicy teekha tikha mild hot spice less more minute min mins within arrive arrives reach reache fast quick quickly free allergic allergy " +
    "without no not dairy gluten soy peanut nut tree office home friend family people person rating rated star above budget " +
    "limit total jaldi rupee make it add show find suggest give send search looking have craving can that whatever recommend " +
    "recommends they what which where is are there today tonight now also just really very too menu open under below 'm im am " +
    "allergen veggie vegetarian vegan non eggetarian ka ki ke hai ho se mein ek do bhai yaar liye wala wali andar kam tak " +
    "keep total same whole cart also first second third pehla doosra dusra teesra fine").split(" "),
);

/** Reads the parts of a request that do not need a language model. */
export function parseRequest(text: string): ParsedRequest {
  const t = clean(text);
  const eta = /\b(?:in|within|under|by|than)\s*(\d{1,3})\s*(?:min|mins|minutes?)\b/.exec(t) ?? /\b(\d{1,3})\s*(?:min|mins|minutes?)\b/.exec(t);
  const rating = /\b(?:rating|rated|stars?)\s*(?:of |above |over |at least )?(\d(?:\.\d)?)|\b(\d(?:\.\d)?)\s*(?:\+|stars?|and above)/.exec(t);
  const spicy = /\b(spicy|spiciest|teekha|tikha|teekhi)\b/.test(t);
  const mild = /\b(mild|not (?:too |very )?spicy|less spicy|kam (?:teekha|tikha|spicy)|no spice)\b/.test(t);
  const forN = new RegExp(`\\bfor (${NUM})\\b(?!\\s*(?:${TIME_UNIT}|rupee))`).exec(t);
  const leading = new RegExp(`\\b(?:order|get me|get|want|add|mangwao|send)\\s+(${NUM})\\s+(?!${TIME_UNIT}|ke\\b|se\\b)[a-z]`).exec(t);
  const quantity = forN?.[1] ?? leading?.[1];
  const maxTotal = extractMaxTotal(text);
  return {
    tokens: queryTokens(t).filter((w) => !NON_FOOD.has(w) && !/^\d+$/.test(w) && !NUMBER_WORDS[w]),
    quantity: quantity ? toNumber(quantity) : null,
    maxTotal,
    maxEta: eta ? Number(eta[1]) : undefined,
    minSpice: spicy && !mild ? 3 : undefined,
    maxSpice: mild ? 2 : undefined,
    minRating: rating ? Number(rating[1] ?? rating[2]) : undefined,
    vegOnly: /\b(veg|vegetarian|veggie)\b/.test(t) && !/\bnon[\s-]?veg/.test(t),
    avoid: extractAllergensFromText(text),
    wantsOrder: /\b(order|add|get me|i want|i'd like|i would like|mangwao|mangwa|chahiye|send me|bring me|need|please)\b/.test(t) || forN !== null,
  };
}

/** "make it two", "do kar do". */
export function parseSetQuantity(text: string): number | null {
  const m = new RegExp(`\\b(?:make (?:it|that|them)|change (?:it )?to)\\s+(${NUM})\\b|^\\s*(${NUM})\\s+kar\\s?do\\b`).exec(clean(text));
  const word = m?.[1] ?? m?.[2];
  return word ? toNumber(word) : null;
}

export function isHinglish(text: string): boolean {
  return /\b(kuch|mujhe|mangwao|mangwa|chahiye|karo|kar do|hai|nahi|nahin|haan|teekha|tikha|khana|aur|ke andar|wala|wali|bhej|hata|kya|kahan|mera|jaldi|bina)\b/i.test(text);
}
