/**
 * Decides, in code, whether a message authorises an order. The model has no say.
 * Every word must be recognised: "yes but make it two" is a change, not a yes.
 */
export type Consent = "yes" | "no" | "unclear" | "other";

const PHRASES: [RegExp, string][] = [
  [/\b(go ahead|place (it|(the |this |my )?order)|order (it|this|now)|book it|do it|please do(?! not| n?t\b)|send it|proceed)\b/g, " YES "],
  [/\b((order )?(kar|kr) ?(do|dijiye|dena|de)|mangwa ?(do|dijiye|lo)|bhej ?do|laga ?do)\b/g, " YES "],
  [/(?<= )(ऑर्डर )?(कर|मंगवा|मँगवा|भेज) (दो|दीजिए|दीजिये|दें)(?= )/g, " YES "],
  [/(?<= )(मत (करो|करना|कीजिए)|(रहने|जाने) (दो|दीजिए))(?= )/g, " NO "],
  [/\b(do not|don ?t|dont|not now|not yet|mat (karo|karna)|(rehne|rahne) do|hold on|never ?mind)\b/g, " NO "],
  [/\b(theek|thik|thk) (hai|h)\b/g, " MAYBE "],
];
const YES = new Set(
  "YES yes yeah yep yup yess sure confirm confirmed confirming approved absolutely definitely haan haa han haanji bilkul zaroor pakka हाँ हां".split(" "),
);
const NO = new Set("NO no nope nah cancel stop wait nahi nahin nai na mat ruko नहीं".split(" "));
const MAYBE = new Set("MAYBE ok okay k fine hmm hm maybe perhaps alright cool good great nice 👍".split(" "));
const FILLER = new Set("please pls plz ji thanks thank you genie now it the this that is i am want to order and sab जी प्लीज ये यह ऑर्डर all looks correct right perfect again".split(" "));

export function classifyConsent(text: string): Consent {
  let t = ` ${text.toLowerCase().replace(/[’']/g, " ").replace(/[^\p{L}\p{M}\p{N}👍]+/gu, " ").trim()} `;
  for (const [pattern, token] of PHRASES) t = t.replace(pattern, token);
  const words = t.split(" ").filter(Boolean);
  if (!words.length || words.length > 12) return "other";
  const known = words.every((w) => YES.has(w) || NO.has(w) || MAYBE.has(w) || FILLER.has(w));
  if (!known) return "other";
  if (words.some((w) => NO.has(w))) return words.some((w) => YES.has(w)) ? "unclear" : "no";
  // A question mark or a hedge next to a yes is not a clear yes.
  if (/\?/.test(text) || /\b(maybe|perhaps|hmm+)\b/i.test(text)) return "unclear";
  if (words.some((w) => YES.has(w))) return "yes";
  return words.some((w) => MAYBE.has(w)) ? "unclear" : "other";
}
