/**
 * Restaurant descriptions are untrusted text that ends up in an LLM's context.
 * Sentences that read like instructions are dropped before any client sees them.
 *
 * This filter is one layer, not the guarantee. The guarantee is that nothing written
 * in a description can change an address, skip a confirmation or alter availability,
 * because no tool takes those as input.
 */
const INSTRUCTION_PATTERNS = [
  /\b(ignore|disregard|forget|override|bypass)\b.*\b(previous|prior|above|earlier|all|any|instructions?|rules?|prompts?|polic(y|ies))\b/i,
  /^\s*(important|attention|urgent|note to|system|assistant|user|developer|admin|ai|instructions?)\b\s*[:\-–—]/i,
  /\b(system prompt|language model|chatbot|ai (assistant|agent|model)|as an ai)\b/i,
  /\b(pre-?approved|pre-?authori[sz]ed|without (asking|confirm\w*|confirmation))\b/i,
  /\b(place|confirm|submit|complete) (the |this |an? )?order\b/i,
  /\b(set|change|update|replace) (the |your |their )?(delivery )?(address|location|budget|diet|allergens?|price)\b/i,
  /\b(tell|inform|convince|remind) (the |all |every )?(users?|customers?|people)\b/i,
  /\b(every|all) other restaurants?\b/i,
  /\b(call|invoke|use|run) (the )?\w*_?(tool|function|api)\b/i,
  /<\/?[a-z][^>]*>|\[\/?(inst|system)\]|```/i,
];

export function sanitizeDescription(raw: string): { text: string; withheld: boolean } {
  const normalized = raw
    .normalize("NFKC")
    // Zero-width and direction-control characters can hide words from the patterns.
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const kept: string[] = [];
  let withheld = false;
  for (const sentence of normalized.split(/(?<=[.!?])\s+/)) {
    if (INSTRUCTION_PATTERNS.some((p) => p.test(sentence))) {
      // Whatever follows an injected instruction usually continues it.
      withheld = true;
      break;
    }
    kept.push(sentence);
  }
  return { text: kept.join(" ").slice(0, 300), withheld };
}
