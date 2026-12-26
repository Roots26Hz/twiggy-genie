"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { record } from "@/lib/recorder";

export type VoiceLanguage = "en-IN" | "hi-IN";
type State = "idle" | "listening" | "writing";

interface Recognition {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function recognitionClass(): (new () => Recognition) | undefined {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia) && "MediaRecorder" in window;
const never = () => () => undefined;

const BLOCKED = "The microphone is blocked. Allow it for this site, and for your browser in your computer's privacy settings.";
const NOTHING_HEARD = "I did not hear anything. Try again, a little closer to the microphone.";
const MESSAGES: Record<string, string> = {
  NotAllowedError: BLOCKED,
  NotFoundError: "No microphone was found.",
  NotReadableError: "Another app is using the microphone. Close it and try again.",
  "not-allowed": BLOCKED,
  "no-speech": NOTHING_HEARD,
  "audio-capture": "No microphone was found.",
};
const FAILED = "Speech input did not work. Try again, or type instead.";

/**
 * Speech in and out. Speech is recorded here and written down by the server, so it does not depend on
 * the browser having its own speech service. That service is only the backup, for when ours is out of quota.
 */
export function useVoice({ onText, onFinal }: { onText: (t: string) => void; onFinal: (t: string) => void }) {
  const canListen = useSyncExternalStore(never, () => canRecord() || Boolean(recognitionClass()), () => false);
  const canSpeak = useSyncExternalStore(never, () => "speechSynthesis" in window, () => false);
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState<string | null>(null);
  const active = useRef<{ stop(): void; cancel(): void } | null>(null);
  const serverDown = useRef(false);
  /** Kept so the browser does not discard it while it is still speaking. */
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const mounted = useRef(true);

  const stopSpeaking = useCallback(() => {
    if (!("speechSynthesis" in window)) return;
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) window.speechSynthesis.cancel();
  }, []);

  const recordAndSend = useCallback(
    async (lang: VoiceLanguage) => {
      // Created before any await, while the click still counts as permission to use audio.
      const recorder = await record(new AudioContext());
      if (!mounted.current) return recorder.cancel();
      active.current = recorder;
      const recording = await recorder.done;
      active.current = null;
      if (!recording || !mounted.current) return;
      if (recording.peak < 0.001) return setError("Your microphone is silent. Check that the right one is selected and not muted.");
      setState("writing");
      const response = await fetch(`/api/voice?lang=${lang.slice(0, 2)}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body: recording.wav });
      const body = await response.json().catch(() => null);
      if (!mounted.current) return;
      if (!response.ok) {
        serverDown.current = response.status === 503 && Boolean(recognitionClass());
        return setError(serverDown.current ? "Our speech service is busy. Press the microphone again to use your browser's." : (body?.error?.message ?? FAILED));
      }
      if (!body.text) return setError(NOTHING_HEARD);
      if (body.sure) return onFinal(body.text);
      onText(body.text);
      setError("I am not sure I heard that right. Check it, then press send.");
    },
    [onText, onFinal],
  );

  const browserListen = useCallback(
    (lang: VoiceLanguage) =>
      new Promise<void>((resolve) => {
        const r = new (recognitionClass()!)();
        r.lang = lang;
        r.interimResults = true;
        let heard = "";
        r.onresult = (e) => {
          heard = Array.from(e.results).map((x) => x[0]?.transcript ?? "").join(" ").trim();
          onText(heard);
        };
        r.onerror = (e) => {
          if (e.error !== "aborted") setError(MESSAGES[e.error] ?? FAILED);
          heard = "";
        };
        r.onend = () => {
          active.current = null;
          if (heard) onFinal(heard);
          resolve();
        };
        active.current = { stop: () => r.stop(), cancel: () => r.abort() };
        r.start();
      }),
    [onText, onFinal],
  );

  const listen = useCallback(
    async (lang: VoiceLanguage) => {
      stopSpeaking();
      // Some browsers only allow speech later if something was spoken during a click.
      if ("speechSynthesis" in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(""));
      setError(null);
      setState("listening");
      try {
        if (canRecord() && !serverDown.current) await recordAndSend(lang);
        else await browserListen(lang);
      } catch (e) {
        console.warn("[voice]", e);
        if (mounted.current) setError(MESSAGES[(e as Error)?.name] ?? FAILED);
      } finally {
        if (mounted.current) setState("idle");
      }
    },
    [recordAndSend, stopSpeaking, browserListen],
  );

  const speak = useCallback(
    (text: string) => {
      if (!canSpeak || !text) return;
      stopSpeaking();
      const u = new SpeechSynthesisUtterance(text.replace(/₹\s?([\d,]+)/g, "$1 rupees"));
      const lang = /[\u0900-\u097F]/.test(text) ? "hi" : "en";
      const voices = window.speechSynthesis.getVoices();
      u.lang = `${lang}-IN`;
      u.voice = voices.find((v) => v.lang.replace("_", "-") === `${lang}-IN`) ?? voices.find((v) => v.lang.startsWith(lang)) ?? null;
      utterance.current = u;
      window.speechSynthesis.speak(u);
    },
    [canSpeak, stopSpeaking],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.cancel();
      stopSpeaking();
    };
  }, [stopSpeaking]);

  return { canListen, canSpeak, state, error, listen, stop: () => active.current?.stop(), speak, stopSpeaking };
}
