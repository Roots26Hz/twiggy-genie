import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4StreamResult } from "@ai-sdk/provider";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { APICallError } from "ai";

export interface Candidate {
  provider: string;
  modelId: string;
  model: LanguageModelV4;
}

export interface Attempt {
  provider: string;
  model: string;
  outcome: "ok" | "rate_limited" | "error";
  latencyMs: number;
}

/** Free-tier models in the order they are tried. Providers without a key are left out. */
export function configuredCandidates(env = process.env): Candidate[] {
  const list: Candidate[] = [];
  const add = (provider: string, models: string, build: (id: string) => unknown) => {
    for (const modelId of models.split(",").map((m) => m.trim()).filter(Boolean)) {
      list.push({ provider, modelId, model: build(modelId) as LanguageModelV4 });
    }
  };
  if (env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const google = createGoogleGenerativeAI({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY });
    add("gemini", env.GEMINI_MODEL || "gemini-3.5-flash-lite,gemini-3.1-flash-lite", (id) => google(id));
  }
  if (env.GROQ_API_KEY) {
    const groq = createGroq({ apiKey: env.GROQ_API_KEY });
    add("groq", env.GROQ_MODEL || "openai/gpt-oss-120b,openai/gpt-oss-20b", (id) => groq(id));
  }
  if (env.OPENROUTER_API_KEY) {
    const openrouter = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY });
    add("openrouter", env.OPENROUTER_MODEL || "openrouter/free", (id) => openrouter(id));
  }
  return list;
}

export class AllProvidersFailedError extends Error {
  constructor(readonly attempts: Attempt[]) {
    super(`No AI provider answered: ${attempts.map((a) => `${a.model} ${a.outcome}`).join(", ") || "none configured"}`);
    this.name = "AllProvidersFailedError";
  }
}

const FIRST_BYTE_TIMEOUT_MS = 9_000;
const STALL_TIMEOUT_MS = 10_000;

/** Ends a stream that goes quiet, as if the connection had dropped, so the caller can recover. */
export function endIfStalled<T extends { type: string }>(source: ReadableStream<T>, onStall: () => void, ms = STALL_TIMEOUT_MS): ReadableStream<T> {
  const reader = source.getReader();
  return new ReadableStream<T>({
    async pull(controller) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const quiet = new Promise<"stalled">((resolve) => {
        timer = setTimeout(() => resolve("stalled"), ms);
      });
      const next = reader.read();
      next.catch(() => undefined);
      const result = await Promise.race([next, quiet]).finally(() => clearTimeout(timer));
      if (result === "stalled") {
        onStall();
        controller.enqueue({ type: "error", error: new Error("Provider stalled") } as unknown as T);
        controller.close();
        void reader.cancel().catch(() => undefined);
      } else if (result.done) controller.close();
      else controller.enqueue(result.value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/** Per process. Skips a provider that just said its quota is used up. */
const coolingUntil = new Map<string, number>();

function cooldownMs(error: unknown): number {
  if (!APICallError.isInstance(error)) return 5_000;
  if (error.statusCode === 429) {
    const detail = `${error.message} ${error.responseBody ?? ""}`;
    const retryAfter = Number(error.responseHeaders?.["retry-after"] ?? /retry in ([\d.]+)s/i.exec(detail)?.[1]);
    const daily = /per day|daily|PerDay|RPD|TPD/i.test(detail);
    if (daily) return Math.max(15 * 60_000, (retryAfter || 0) * 1000);
    return Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 20_000;
  }
  // A bad key or a retired model will not fix itself in seconds.
  return error.statusCode && error.statusCode < 500 && error.statusCode !== 408 ? 10 * 60_000 : 5_000;
}

/**
 * One model that tries each candidate until one starts answering. A provider that
 * fails after it has begun streaming is not retried, so no text is ever repeated.
 */
export function fallbackModel(candidates: Candidate[], onAttempt: (a: Attempt) => void): LanguageModelV4 {
  const doStream = async (options: LanguageModelV4CallOptions): Promise<LanguageModelV4StreamResult> => {
    const attempts: Attempt[] = [];
    for (const { provider, modelId, model } of candidates) {
      const key = `${provider}:${modelId}`;
      if ((coolingUntil.get(key) ?? 0) > Date.now()) continue;
      const started = Date.now();
      const record = (outcome: Attempt["outcome"]) => {
        const attempt = { provider, model: modelId, outcome, latencyMs: Date.now() - started };
        attempts.push(attempt);
        onAttempt(attempt);
      };
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(new Error("Provider timed out")), FIRST_BYTE_TIMEOUT_MS);
      try {
        const signal = options.abortSignal ? AbortSignal.any([options.abortSignal, timeout.signal]) : timeout.signal;
        const result = await model.doStream({ ...options, abortSignal: signal });
        record("ok");
        const stream = endIfStalled(result.stream, () => {
          console.warn(`[genie] ${key} stalled mid-reply`);
          coolingUntil.set(key, Date.now() + 30_000);
          timeout.abort(new Error("Provider stalled"));
        });
        return { ...result, stream };
      } catch (error) {
        if (options.abortSignal?.aborted) throw error;
        const limited = APICallError.isInstance(error) && error.statusCode === 429;
        record(limited ? "rate_limited" : "error");
        coolingUntil.set(key, Date.now() + cooldownMs(error));
        const quota = APICallError.isInstance(error) ? /"quotaId":\s*"([^"]+)"/.exec(error.responseBody ?? "")?.[1] : undefined;
        console.warn(`[genie] ${key} unavailable: ${quota ?? (error instanceof Error ? error.message.slice(0, 200) : "unknown")}`);
      } finally {
        clearTimeout(timer);
      }
    }
    throw new AllProvidersFailedError(attempts);
  };
  return {
    specificationVersion: "v4",
    provider: "twiggy",
    modelId: "genie-fallback",
    supportedUrls: {},
    doStream,
    doGenerate: () => Promise.reject(new Error("Genie only streams")),
  };
}
