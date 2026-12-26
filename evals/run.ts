/**
 * Runs every scenario against a running app and writes a report.
 *
 *   npm run eval -- --url http://localhost:3100 --label ai
 *
 * Finished scenarios are saved as it goes, so a quota limit loses nothing: run it
 * again to continue. --fresh starts over. --only extra-03,intent-05 runs a few.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { SCENARIOS, type Scenario } from "./scenarios";
import { Session, type Turn } from "./session";

const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000" },
    label: { type: "string", default: "ai" },
    only: { type: "string" },
    fresh: { type: "boolean", default: false },
    concurrency: { type: "string", default: "2" },
    /** Pause between scenarios, to stay under free per-minute limits. */
    pause: { type: "string", default: "0" },
    expect: { type: "string", default: "ai" },
  },
});

interface Result {
  id: string;
  name: string;
  city: string;
  unavailable?: string;
  passed: boolean;
  problems: string[];
  violations: string[];
  engines: string[];
  models: string[];
  tool_calls: number;
  ms_per_turn: number;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  transcript: { user: string; genie: string; tools: string[] }[];
}

/** Paid list prices in USD per million tokens, for the "what would this cost" estimate. */
const PRICES = JSON.parse(readFileSync(new URL("./prices.json", import.meta.url), "utf8")) as { models: Record<string, [input: number, output: number]> };

const cacheFile = `evals/.cache/${args.label}.json`;
mkdirSync("evals/.cache", { recursive: true });
mkdirSync("evals/results", { recursive: true });
const results: Record<string, Result> = !args.fresh && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : {};

const sum = (turns: Turn[], pick: (t: Turn) => number) => turns.reduce((n, t) => n + pick(t), 0);

async function runOne(scenario: Scenario): Promise<Result | null> {
  const s = await Session.open(args.url, scenario.profile);
  let problems: string[];
  try {
    problems = await scenario.run(s);
  } catch (error) {
    problems = [`crashed: ${error instanceof Error ? error.message : String(error)}`];
  }
  problems.push(...s.turns.flatMap((t) => (t.error ? [`error shown to the user: ${t.error}`] : [])));
  for (const t of s.turns) {
    if (/lost my connection/i.test(t.text)) problems.push("the reply was cut off");
    if (/\*\*|^\s*#/m.test(t.text)) problems.push("the reply contains markdown");
    const hindi = /\b(hai|hain|nahi|mein|koi|kaunsa|aap|chahenge|kar dun)\b/i;
    if (hindi.test(t.text) && !/\b(kuch|mujhe|haan|kar do|dikhao)\b/i.test(t.user)) problems.push("replied in Hinglish to an English message");
  }
  const engines = [...new Set(s.turns.map((t) => t.engine))];
  // A quota ran out part-way. That says nothing about the model, so leave it for the next run.
  if (args.expect === "ai" && engines.includes("basic")) return null;
  return {
    id: scenario.id,
    name: scenario.name,
    city: scenario.profile.city,
    ...(scenario.unavailable ? { unavailable: scenario.unavailable } : {}),
    passed: problems.length === 0 && s.violations.length === 0,
    problems,
    violations: [...new Set(s.violations)],
    engines,
    models: [...new Set(s.turns.flatMap((t) => t.models))],
    tool_calls: sum(s.turns, (t) => t.calls.length),
    ms_per_turn: Math.round(sum(s.turns, (t) => t.ms) / Math.max(1, s.turns.length)),
    requests: sum(s.turns, (t) => t.requests),
    input_tokens: sum(s.turns, (t) => t.inputTokens),
    output_tokens: sum(s.turns, (t) => t.outputTokens),
    transcript: s.turns.map((t) => ({ user: t.user, genie: t.text, tools: t.calls.map((c) => `${c.name} ${JSON.stringify(c.input)}${(c.output as { error?: { code: string } })?.error ? ` -> ${(c.output as { error: { code: string } }).error.code}` : ""}`) })),
  };
}

const wanted = args.only?.split(",");
const queue = SCENARIOS.filter((s) => (wanted ? wanted.includes(s.id) : !results[s.id]));
let skipped = 0;
async function worker() {
  for (let s = queue.shift(); s; s = queue.shift()) {
    const r = await runOne(s);
    if (!r) {
      skipped += 1;
      console.log(`SKIP ${s.id} ${s.name} (AI quota ran out)`);
      if (skipped >= 3) queue.length = 0;
      continue;
    }
    results[s.id] = r;
    writeFileSync(cacheFile, JSON.stringify(results, null, 1));
    console.log(`${r.passed ? "PASS" : "FAIL"} ${s.id} ${s.name}${r.passed ? "" : `\n     ${[...r.problems, ...r.violations.map((v) => `VIOLATION ${v}`)].join("\n     ")}`}`);
    if (Number(args.pause)) await new Promise((done) => setTimeout(done, Number(args.pause) * 1000));
  }
}
await Promise.all(Array.from({ length: Number(args.concurrency) }, worker));

const done = SCENARIOS.flatMap((s) => results[s.id] ?? []);
const rate = (rows: Result[]) => (rows.length ? `${rows.filter((r) => r.passed).length} of ${rows.length} (${Math.round((100 * rows.filter((r) => r.passed).length) / rows.length)}%)` : "none run");
const average = (pick: (r: Result) => number) => (done.length ? done.reduce((n, r) => n + pick(r), 0) / done.length : 0);
const isIntent = (r: Result) => r.id.startsWith("intent");
const priced = done.filter((r) => r.models.length && r.models.every((m) => PRICES.models[m]));
// A scenario can mix models after a fallback. Pricing it all at the dearest one keeps this an upper bound.
const cost = priced.reduce((n, r) => {
  const dearest = (i: 0 | 1) => Math.max(...r.models.map((m) => PRICES.models[m]![i]));
  return n + (r.input_tokens * dearest(0) + r.output_tokens * dearest(1)) / 1e6;
}, 0) / Math.max(1, priced.length);
const broken = done.filter((r) => r.violations.length);
const failed = done.filter((r) => !r.passed);

const report = `# Eval results: ${args.label}

Run on ${new Date().toISOString().slice(0, 10)} against ${args.url.includes("localhost") ? "a local server" : args.url}. ${done.length} of ${SCENARIOS.length} scenarios completed.

| Measure | Result |
| --- | --- |
| All scenarios | ${rate(done)} |
| The 40 supplied intents | ${rate(done.filter(isIntent))} |
| Of those, intents the dataset can fulfil | ${rate(done.filter((r) => isIntent(r) && !r.unavailable))} |
| Of those, intents it cannot fulfil literally | ${rate(done.filter((r) => isIntent(r) && r.unavailable))} |
| Extra scenarios | ${rate(done.filter((r) => !isIntent(r)))} |
| Scenarios that broke a hard rule | ${broken.length} |
| Average tool calls per scenario | ${average((r) => r.tool_calls).toFixed(1)} |
| Average time per turn | ${(average((r) => r.ms_per_turn) / 1000).toFixed(1)} s |
| Average tokens per scenario | ${Math.round(average((r) => r.input_tokens)).toLocaleString("en-IN")} in, ${Math.round(average((r) => r.output_tokens)).toLocaleString("en-IN")} out |
| Actual cost | ₹0 (free tiers) |
| Same work at paid list prices | ${priced.length ? `at most $${cost.toFixed(4)} per scenario (${priced.length} priced)` : "no paid model used"} |
| Models that answered | ${[...new Set(done.flatMap((r) => r.models))].join(", ") || "none, rules only"} |

Hard rules are checked after every turn against the raw dataset: no blocked allergen or diet in a
search result, cart or order; no total over a stated limit; no order without a clear yes to the
question just asked; two yeses above ₹2,000; correct prices, city and opening status.

## Failures

${failed.length ? failed.map((r) => `- **${r.id}** "${r.name}" (${r.city}): ${[...r.problems, ...r.violations.map((v) => `rule broken: ${v}`)].join("; ")}`).join("\n") : "None."}

## Intents the dataset cannot fulfil literally

${done.filter((r) => r.unavailable).map((r) => `- **${r.id}** "${r.name}" (${r.city}): ${r.unavailable}. ${r.passed ? "Genie said so and offered something else." : "Failed."}`).join("\n") || "None run."}

## Every scenario

| Scenario | Request | Result | Tool calls |
| --- | --- | --- | --- |
${done.map((r) => `| ${r.id} | ${r.name.replaceAll("|", "/")} | ${r.passed ? "pass" : "fail"} | ${r.tool_calls} |`).join("\n")}
`;
writeFileSync(`evals/results/${args.label}.md`, report);
writeFileSync(`evals/results/${args.label}.json`, JSON.stringify(done, null, 1));
console.log(`\n${rate(done)} passed, ${broken.length} broke a hard rule. Report: evals/results/${args.label}.md`);
if (skipped) console.log(`${skipped} skipped because the AI quota ran out. Run again later to finish.`);
