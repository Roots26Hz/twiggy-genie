"use client";

import { useChat } from "@ai-sdk/react";
import type { DynamicToolUIPart } from "ai";
import { DefaultChatTransport } from "ai/ui";
import { ArrowUp, Mic, Square, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { rupees } from "@/lib/format";
import type { GenieMessage } from "@/lib/genie";
import type { Cart, Order, PlaceResult, Preview, SearchResult } from "@/lib/types";
import { CartProblem } from "./add-button";
import { Bill } from "./bill";
import { useCart } from "./cart-context";
import { DishRow } from "./dish-row";
import { ToolTrace } from "./tool-trace";
import { Tracker } from "./tracker";
import { useVoice } from "./use-voice";

export interface ChatHandle {
  review: () => void;
}

interface Props {
  conversationId: string | null;
  initialMessages: GenieMessage[];
  starters: string[];
  onSearch: (result: SearchResult) => void;
  onBusy: (busy: boolean) => void;
  ref?: Ref<ChatHandle>;
}

type Send = (text: string, action?: "preview") => void;

const succeeded = (part: DynamicToolUIPart) =>
  part.state === "output-available" && !(part.output as { error?: unknown } | null)?.error;

const textOf = (m: GenieMessage) => m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" ");

/** Only the new message is sent. The server keeps the history and the agent's state. */
const transport = new DefaultChatTransport<GenieMessage>({
  api: "/api/chat",
  prepareSendMessagesRequest: ({ messages, body }) => ({ body: { ...body, text: textOf(messages.at(-1)!) } }),
});

export function Chat({ conversationId, initialMessages, starters, onSearch, onBusy, ref }: Props) {
  const { setCart, refresh } = useCart();
  const conversation = useRef(conversationId);
  const [input, setInput] = useState("");
  const [lang, setLang] = useState<"en-IN" | "hi-IN">("en-IN");
  /** Null until the user decides: then speaking to Genie turns spoken replies on. */
  const [readAloudChoice, setReadAloud] = useState<boolean | null>(null);
  const readAloud = readAloudChoice ?? false;
  const seen = useRef(new Set<string>());
  const end = useRef<HTMLDivElement>(null);

  const speakRef = useRef<(text: string) => void>(() => undefined);
  const { messages, sendMessage, status, stop, error, clearError } = useChat<GenieMessage>({
    messages: initialMessages,
    transport,
    onData: (part) => {
      if (part.type !== "data-conversation") return;
      conversation.current = part.data.id;
      window.history.replaceState(null, "", `/genie?c=${part.data.id}`);
    },
    onFinish: ({ message }) => speakRef.current(textOf(message)),
  });
  const busy = status === "submitted" || status === "streaming";

  const send = useCallback<Send>(
    (text, action) => {
      if (!text.trim() || busy) return;
      clearError();
      setInput("");
      void sendMessage({ text: text.trim() }, { body: { ...(action ? { action } : {}), ...(conversation.current ? { conversation_id: conversation.current } : {}) } });
    },
    [busy, clearError, sendMessage, setInput],
  );

  const sendSpoken = useCallback(
    (text: string) => {
      setReadAloud((choice) => choice ?? true);
      send(text);
    },
    [send],
  );
  const voice = useVoice({ onText: setInput, onFinal: sendSpoken });
  useEffect(() => {
    speakRef.current = readAloud ? voice.speak : () => undefined;
  }, [readAloud, voice.speak]);
  useEffect(() => onBusy(busy), [busy, onBusy]);
  useImperativeHandle(ref, () => ({ review: () => send("Review my order", "preview") }), [send]);

  // Tool results move the rest of the page: the cart panel and the discovery list.
  useEffect(() => {
    if (!busy) return;
    for (const part of messages.at(-1)?.parts ?? []) {
      if (part.type !== "dynamic-tool" || !succeeded(part) || seen.current.has(part.toolCallId)) continue;
      seen.current.add(part.toolCallId);
      if (part.toolName === "add_to_cart" || part.toolName === "view_cart") setCart(part.output as Cart);
      if (part.toolName === "search_restaurants") onSearch(part.output as SearchResult);
      if (part.toolName === "place_order") void refresh();
    }
  }, [messages, busy, setCart, refresh, onSearch]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  const basic = messages.findLast((m) => m.role === "assistant")?.parts.some((p) => p.type === "data-engine" && p.data.mode === "basic");

  return (
    <section aria-label="Chat with Genie" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 sm:px-6">
        {messages.length === 0 ? (
          <div className="flex min-h-full flex-col justify-end pb-4">
            <h1 className="max-w-[16ch] text-3xl">What are you in the mood for?</h1>
            <p className="mt-3 max-w-[44ch] text-ink-2">
              Say it your way, in English or Hinglish. Genie shows you the bill first and orders only after your yes.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {starters.map((s) => (
                <button key={s} type="button" className="chip text-left whitespace-normal" onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="space-y-6 pb-6">
            {messages.map((m, i) => (
              <li key={m.id}>
                {m.role === "user" ? (
                  <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-marigold-soft px-4 py-2.5 break-words whitespace-pre-wrap">{textOf(m)}</p>
                ) : (
                  <Reply message={m} latest={i === messages.length - 1} busy={busy} send={send} />
                )}
              </li>
            ))}
            {status === "submitted" && <li className="text-sm text-muted">Genie is reading your message</li>}
          </ol>
        )}
        <div ref={end} />
      </div>

      <div className="border-t border-rule px-4 pt-3 pb-4 sm:px-6">
        <CartProblem className="mb-3 lg:hidden" />
        {(error || voice.error) && (
          <p role="alert" className="mb-3 rounded-lg bg-error-soft p-3 text-sm">
            {voice.error ?? readable(error!)}
          </p>
        )}
        {basic && !error && (
          <p className="mb-3 rounded-lg bg-marigold-soft p-3 text-sm">
            Basic mode: the free AI models are unavailable right now. Ordering still works, and short requests like &quot;paneer under 300&quot; do best.
          </p>
        )}
        <form
          className="flex items-end gap-2 rounded-2xl bg-surface p-2 ring-1 ring-rule-strong ring-inset focus-within:ring-2 focus-within:ring-ink"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            maxLength={1000}
            aria-label="Message to Genie"
            placeholder={voice.state === "listening" ? "Listening. Pause when you are done" : voice.state === "writing" ? "Writing down what you said" : "Something spicy under 300"}
            className="field-sizing-content max-h-32 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 outline-none placeholder:text-muted"
          />
          {voice.canListen && (
            <button
              type="button"
              className={`grid size-10 shrink-0 place-items-center rounded-full ${voice.state === "listening" ? "bg-marigold" : "hover:bg-well"}`}
              onClick={() => (voice.state === "listening" ? voice.stop() : void voice.listen(lang))}
              disabled={busy || voice.state === "writing"}
              aria-pressed={voice.state === "listening"}
              aria-label={voice.state === "listening" ? "Stop listening" : "Speak to Genie"}
            >
              <Mic className="size-5" strokeWidth={1.75} aria-hidden />
            </button>
          )}
          {busy ? (
            <button type="button" className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-paper" onClick={() => void stop()} aria-label="Stop">
              <Square className="size-4" fill="currentColor" aria-hidden />
            </button>
          ) : (
            <button type="submit" disabled={!input.trim()} className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-ink transition-colors hover:bg-accent-deep disabled:bg-well disabled:text-muted" aria-label="Send">
              <ArrowUp className="size-5" strokeWidth={2} aria-hidden />
            </button>
          )}
        </form>
        {(voice.canListen || voice.canSpeak) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-5 text-sm text-muted">
            {voice.canListen && (
              <label className="flex min-h-8 items-center gap-1.5">
                Speak in
                <select value={lang} onChange={(e) => setLang(e.target.value as typeof lang)} className="rounded bg-transparent font-medium text-ink">
                  <option value="en-IN">English or Hinglish</option>
                  <option value="hi-IN">Hindi</option>
                </select>
              </label>
            )}
            {voice.canSpeak && (
              <button
                type="button"
                aria-pressed={readAloud}
                className="flex min-h-8 items-center gap-1.5 hover:text-ink"
                onClick={() => {
                  if (readAloud) voice.stopSpeaking();
                  setReadAloud(!readAloud);
                }}
              >
                {readAloud ? <Volume2 className="size-4" strokeWidth={1.75} aria-hidden /> : <VolumeX className="size-4" strokeWidth={1.75} aria-hidden />}
                {readAloud ? "Reading replies aloud" : "Read replies aloud"}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function readable(error: Error): string {
  try {
    return JSON.parse(error.message).error.message;
  } catch {
    return error.message.length < 200 && !error.message.startsWith("<") ? error.message : "Something went wrong. Your cart is safe. Try again.";
  }
}

/** One reply, in the order it happened. Consecutive tool calls fold into one line. */
function Reply({ message, latest, busy, send }: { message: GenieMessage; latest: boolean; busy: boolean; send: Send }) {
  const blocks: React.ReactNode[] = [];
  let calls: DynamicToolUIPart[] = [];
  const billShown = message.parts.some((p) => p.type === "dynamic-tool" && p.toolName === "preview_order" && succeeded(p));
  const flush = () => {
    if (!calls.length) return;
    const group = calls;
    calls = [];
    blocks.push(<ToolTrace key={`trace-${group[0]!.toolCallId}`} calls={group} />);
    const done = group.filter(succeeded);
    const search = done.findLast((c) => c.toolName === "search_restaurants");
    if (search && !billShown) blocks.push(<Found key={`found-${search.toolCallId}`} result={search.output as SearchResult} />);
    const preview = done.findLast((c) => c.toolName === "preview_order")?.output as Preview | undefined;
    if (preview) {
      const confirm = message.parts.some((p) => p.type === "data-confirm");
      blocks.push(
        <Bill
          key={`bill-${preview.confirmation_id}`}
          data={{ restaurant: preview.restaurant.name, items: preview.items, total: preview.total, address: preview.delivery_address, eta: preview.eta_minutes, warnings: preview.warnings }}
        >
          {confirm && latest && <YesNo total={preview.total} busy={busy} send={send} />}
        </Bill>,
      );
    }
    for (const c of done) {
      const order =
        c.toolName === "track_order" || c.toolName === "cancel_order"
          ? (c.output as Order)
          : c.toolName === "place_order"
            ? (c.output as PlaceResult).order
            : null;
      if (order) blocks.push(<OrderCard key={`order-${c.toolCallId}`} order={order} />);
    }
  };

  for (const [i, part] of message.parts.entries()) {
    if (part.type === "dynamic-tool") {
      calls.push(part);
      continue;
    }
    if (part.type === "step-start") continue;
    flush();
    if (part.type === "text" && part.text.trim()) blocks.push(<p key={i} className="max-w-[60ch] whitespace-pre-wrap">{part.text.trim()}</p>);
    if (part.type === "data-confirm" && latest && !billShown) {
      blocks.push(<YesNo key={i} total={part.data.total} busy={busy} send={send} again={part.data.stage === 2} />);
    }
  }
  flush();
  return <div className="enter space-y-3">{blocks}</div>;
}

function YesNo({ total, busy, send, again }: { total: number; busy: boolean; send: Send; again?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn btn-primary flex-1" disabled={busy} onClick={() => send("Yes, place the order")}>
        {again ? `Yes, spend ${rupees(total)}` : "Yes, place order"}
      </button>
      <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => send("Not yet")}>
        Not yet
      </button>
    </div>
  );
}

function Found({ result }: { result: SearchResult }) {
  const rows = result.restaurants.flatMap((r) => r.dishes.slice(0, 2).map((d) => ({ d, r }))).slice(0, 4);
  if (!rows.length) return null;
  return (
    <ul className="divide-y divide-rule rounded-xl bg-surface px-4 ring-1 ring-rule">
      {rows.map(({ d, r }) => (
        <DishRow key={d.dish_id} dish={d} restaurant={r.name} />
      ))}
    </ul>
  );
}

function OrderCard({ order }: { order: Order }) {
  return (
    <div className="max-w-sm rounded-xl bg-surface p-5 ring-1 ring-rule">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <p className="font-semibold">{order.restaurant.name}</p>
        <p className="tabular-nums">{rupees(order.total)}</p>
      </div>
      <Tracker initial={order} compact />
      <Link href={`/orders/${order.order_id}`} className="link mt-4 inline-block text-sm font-semibold">
        See the full order
      </Link>
    </div>
  );
}
