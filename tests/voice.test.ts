import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWav } from "../src/lib/recorder";
import { readWhisper, transcribe } from "../src/server/agent/transcribe";

const segment = (no_speech_prob: number, avg_logprob = -0.3) => ({ no_speech_prob, avg_logprob });
const env = { GROQ_API_KEY: "g", GOOGLE_GENERATIVE_AI_API_KEY: "k" } as unknown as NodeJS.ProcessEnv;
const audio = new Uint8Array(2000);
const whisper = (text: string, no_speech = 0.01) => Response.json({ text, segments: [segment(no_speech)] });
const gemini = (text: string) => Response.json({ candidates: [{ content: { parts: [{ text }] } }] });

afterEach(() => vi.unstubAllGlobals());

describe("speech to text", () => {
  it("keeps clear speech and drops words invented for silence", () => {
    expect(readWhisper({ text: " Yes.", segments: [segment(0.02)] })).toEqual({ text: "Yes.", sure: true });
    expect(readWhisper({ text: " Thank you for watching!", segments: [segment(0.99)] }).text).toBe("");
    expect(readWhisper({ text: " .", segments: [segment(0.1)] }).text).toBe("");
  });

  it("does not send words it is unsure of", () => {
    expect(readWhisper({ text: "yes", segments: [segment(0.1, -1.4)] }).sure).toBe(false);
    expect(readWhisper({ text: "hmm yes", segments: [segment(0.9), segment(0.1)] }).sure).toBe(false);
  });

  it("moves to the next service when one is out of quota", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("", { status: 429 })).mockResolvedValueOnce(whisper("masala dosa"));
    vi.stubGlobal("fetch", fetch);
    expect(await transcribe(audio, "en", env)).toEqual({ text: "masala dosa", sure: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("never auto-sends from a service without a confidence score", async () => {
    const busy = () => new Response("", { status: 429 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy()).mockResolvedValueOnce(gemini("yes")));
    expect(await transcribe(audio, "en", env)).toEqual({ text: "yes", sure: false });
  });

  it("says so when nothing can answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await transcribe(audio, "en", env)).toBeNull();
    expect(await transcribe(audio, "en", {} as NodeJS.ProcessEnv)).toBeNull();
  });
});

it("writes a valid WAV header", async () => {
  const bytes = new DataView(await encodeWav(new Float32Array([0, 1, -1])).arrayBuffer());
  expect(bytes.byteLength).toBe(50);
  expect(bytes.getUint32(24, true)).toBe(16_000);
  expect([bytes.getInt16(46, true), bytes.getInt16(48, true)]).toEqual([32767, -32767]);
});
