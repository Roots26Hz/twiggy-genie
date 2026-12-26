"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function recognitionClass(): (new () => Recognition) | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const never = () => () => undefined;

const MESSAGES: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser settings to speak to Genie.",
  "service-not-allowed": "This browser does not allow speech input here.",
  "no-speech": "I did not hear anything. Try again.",
  "audio-capture": "No microphone was found.",
  network: "Speech input needs a connection. Try again, or type instead.",
};

/** Speech in and out using the browser's own engines. Hidden where they are missing. */
export function useVoice({ onText, onFinal }: { onText: (t: string) => void; onFinal: (t: string) => void }) {
  const canListen = useSyncExternalStore(never, () => Boolean(recognitionClass()), () => false);
  const canSpeak = useSyncExternalStore(never, () => "speechSynthesis" in window, () => false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<Recognition | null>(null);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const listen = useCallback(
    (lang: string) => {
      const Recognizer = recognitionClass();
      if (!Recognizer) return;
      stopSpeaking();
      setError(null);
      const r = new Recognizer();
      r.lang = lang;
      r.interimResults = true;
      r.continuous = false;
      let heard = "";
      r.onresult = (e) => {
        heard = Array.from(e.results).map((x) => x[0]?.transcript ?? "").join(" ").trim();
        onText(heard);
      };
      r.onerror = (e) => {
        if (e.error !== "aborted") setError(MESSAGES[e.error] ?? "Speech input stopped. Try again.");
        heard = "";
      };
      r.onend = () => {
        setListening(false);
        active.current = null;
        if (heard) onFinal(heard);
      };
      active.current = r;
      setListening(true);
      r.start();
    },
    [onText, onFinal, stopSpeaking],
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
      window.speechSynthesis.speak(u);
    },
    [canSpeak, stopSpeaking],
  );

  useEffect(
    () => () => {
      active.current?.abort();
      stopSpeaking();
    },
    [stopSpeaking],
  );

  return { canListen, canSpeak, listening, error, listen, stop: () => active.current?.stop(), speak, stopSpeaking };
}
