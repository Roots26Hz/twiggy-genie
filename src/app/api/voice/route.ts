import { transcribe } from "@/server/agent/transcribe";
import { DomainError } from "@/server/domain/errors";
import { userRoute } from "@/server/http/api";
import { DAY, enforceLimit, MINUTE } from "@/server/http/rate-limit";

export const maxDuration = 45;

/** 25 seconds of 16 kHz mono WAV. */
const MAX_BYTES = 25 * 32_000 + 44;

/** Turns a short WAV recording into text. The audio is not stored. */
export const POST = userRoute(async ({ db, user, request }) => {
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw new DomainError("VALIDATION", "Keep recordings under 25 seconds.");
  await enforceLimit(db, `voice:${user.id}`, 12, MINUTE);
  await enforceLimit(db, `voice-day:${user.id}`, 80, DAY);
  const audio = new Uint8Array(await request.arrayBuffer());
  if (audio.length > MAX_BYTES) throw new DomainError("VALIDATION", "Keep recordings under 25 seconds.");
  if (audio.length < 1000 || String.fromCharCode(...audio.subarray(0, 4)) !== "RIFF") throw new DomainError("VALIDATION", "Send a WAV recording.");
  const language = new URL(request.url).searchParams.get("lang") === "hi" ? "hi" : "en";
  const result = await transcribe(audio, language);
  return result ?? Response.json({ error: { code: "VOICE_UNAVAILABLE", message: "Speech input is busy right now. Type instead, or try again in a minute." } }, { status: 503 });
});
