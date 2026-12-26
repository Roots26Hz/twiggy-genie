export type SpokenLanguage = "en" | "hi";

/** `sure` is false when the words should be shown for checking instead of being sent. */
export type Transcript = { text: string; sure: boolean };

const GROQ_MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"];
const GEMINI_MODEL = "gemini-3.5-flash-lite";
const TIMEOUT_MS = 12_000;

/** Food words only. A "yes" here could be echoed back from noise and place an order. */
const PROMPT: Record<SpokenLanguage, string> = {
  en: "Food order in Indian English or Hinglish, in Latin script: mujhe 300 ke andar masala dosa chahiye, teekha, mangwao, paneer, biryani.",
  hi: "खाने का ऑर्डर: मसाला डोसा, पनीर, बिरयानी, तीखा।",
};

interface WhisperResult {
  text: string;
  segments?: { no_speech_prob: number; avg_logprob: number }[];
}

/** Whisper invents text for silence ("Thank you for watching!"), but its own scores give it away. */
export function readWhisper({ text, segments = [] }: WhisperResult): Transcript {
  const heard = segments.filter((s) => s.no_speech_prob < 0.6);
  const words = text.trim();
  if (!heard.length || !/[\p{L}\p{N}]/u.test(words)) return { text: "", sure: false };
  return { text: words, sure: heard.length === segments.length && heard.every((s) => s.avg_logprob > -1) };
}

async function whisper(model: string, key: string, audio: Uint8Array<ArrayBuffer>, language: SpokenLanguage): Promise<Transcript> {
  const form = new FormData();
  form.set("file", new Blob([audio], { type: "audio/wav" }), "speech.wav");
  form.set("model", model);
  form.set("language", language);
  form.set("prompt", PROMPT[language]);
  form.set("temperature", "0");
  form.set("response_format", "verbose_json");
  const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${model} ${response.status}`);
  return readWhisper((await response.json()) as WhisperResult);
}

/** Gives no confidence score, so its words are never sent without the user looking. */
async function gemini(key: string, audio: Uint8Array<ArrayBuffer>, language: SpokenLanguage): Promise<Transcript> {
  const script = language === "hi" ? "in Devanagari" : "in Latin script, keeping Hinglish as Hinglish";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: `Write down exactly what is said, ${script}. Do not answer it. If nobody speaks, write only NO_SPEECH.` },
          { inlineData: { mimeType: "audio/wav", data: Buffer.from(audio).toString("base64") } },
        ],
      }],
      generationConfig: { temperature: 0, maxOutputTokens: 200 },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${GEMINI_MODEL} ${response.status}`);
  const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  return { text: text.includes("NO_SPEECH") ? "" : text, sure: false };
}

/** Tries each free service in turn. Returns null when none can answer. */
export async function transcribe(audio: Uint8Array<ArrayBuffer>, language: SpokenLanguage, env = process.env): Promise<Transcript | null> {
  const { GROQ_API_KEY: groq, GOOGLE_GENERATIVE_AI_API_KEY: google } = env;
  const services = [
    ...(groq ? GROQ_MODELS.map((m) => () => whisper(m, groq, audio, language)) : []),
    ...(google ? [() => gemini(google, audio, language)] : []),
  ];
  for (const service of services) {
    try {
      return await service();
    } catch (error) {
      console.warn(`[voice] unavailable: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  return null;
}
