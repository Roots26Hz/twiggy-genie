"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { rupees } from "@/lib/format";
import type { GenieMessage } from "@/lib/genie";
import type { SearchResult } from "@/lib/types";
import { useCart } from "./cart-context";
import { CartPanel } from "./cart-panel";
import { Chat, type ChatHandle } from "./chat";
import { Discovery } from "./discovery";

type Tab = "chat" | "browse";

interface Props {
  conversationId: string | null;
  initialMessages: GenieMessage[];
  conversations: { id: string; title: string }[];
  nearby: SearchResult;
  starters: string[];
  reviewOnOpen: boolean;
}

export function GenieScreen({ conversationId, initialMessages, conversations, nearby, starters, reviewOnOpen }: Props) {
  const { cart } = useCart();
  const [tab, setTab] = useState<Tab>("chat");
  const [found, setFound] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const chat = useRef<ChatHandle>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const clearFound = useCallback(() => setFound(null), []);

  const review = useCallback(() => {
    sheet.current?.close();
    setTab("chat");
    chat.current?.review();
  }, []);

  const opened = useRef(false);
  useEffect(() => {
    if (!reviewOnOpen || opened.current) return;
    // Wait for the mount to settle: a message sent during it is dropped if React re-runs effects.
    const timer = setTimeout(() => {
      opened.current = true;
      review();
    }, 0);
    return () => clearTimeout(timer);
  }, [reviewOnOpen, review]);

  return (
    <main className="mx-auto flex h-[calc(100dvh-93px)] max-w-[1440px] flex-col sm:h-[calc(100dvh-65px)]">
      <div className="flex items-center gap-1 border-b border-rule px-2 lg:hidden">
        <div className="flex gap-1" role="group" aria-label="View">
          {(["chat", "browse"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={`my-1 min-h-9 rounded-full px-4 text-sm ${tab === t ? "bg-ink font-semibold text-paper" : "text-ink-2"}`}>
              {t === "chat" ? "Chat" : "Browse"}
            </button>
          ))}
        </div>
        <ChatLinks conversations={conversations} className="ml-auto pr-2" />
      </div>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_320px]">
        <div className={`min-h-0 flex-col ${tab === "chat" ? "flex" : "hidden"} lg:flex`}>
          <div className="hidden border-b border-rule px-6 lg:block">
            <ChatLinks conversations={conversations} />
          </div>
          <div className="min-h-0 flex-1">
            <Chat ref={chat} conversationId={conversationId} initialMessages={initialMessages} starters={starters} onSearch={setFound} onBusy={setBusy} />
          </div>
        </div>
        <div className={`min-h-0 border-rule lg:block lg:border-l ${tab === "browse" ? "" : "hidden"}`}>
          <Discovery nearby={nearby} found={found} onBrowse={clearFound} />
        </div>
        <aside className="hidden min-h-0 border-l border-rule bg-surface xl:block">
          <CartPanel onReview={review} reviewing={busy} />
        </aside>
      </div>

      {cart.items.length > 0 && (
        <button type="button" onClick={() => sheet.current?.showModal()} className="flex min-h-14 items-center justify-between bg-ink px-5 font-semibold text-paper xl:hidden">
          <span>
            {cart.item_count} {cart.item_count === 1 ? "item" : "items"} in cart
          </span>
          <span className="tabular-nums">{rupees(cart.total)}</span>
        </button>
      )}
      <dialog
        ref={sheet}
        aria-label="Cart"
        onClick={(e) => e.target === sheet.current && sheet.current.close()}
        className="m-0 mt-auto max-h-[85dvh] w-full max-w-none rounded-t-2xl bg-surface text-ink backdrop:bg-ink/40 open:flex open:flex-col sm:mx-auto sm:max-w-md"
      >
        <CartPanel onReview={review} reviewing={busy} />
        <button type="button" className="min-h-11 border-t border-rule text-sm font-semibold" onClick={() => sheet.current?.close()}>
          Close
        </button>
      </dialog>
    </main>
  );
}

function ChatLinks({ conversations, className = "" }: { conversations: Props["conversations"]; className?: string }) {
  return (
    <div className={`flex items-center gap-5 text-sm text-muted ${className}`}>
      {/* Plain links: a full load gives the chat a clean start. */}
      <a href="/genie" className="py-2.5 hover:text-ink">
        New chat
      </a>
      {conversations.length > 0 && (
        <details className="relative">
          <summary className="list-none py-2.5 hover:text-ink">Past chats</summary>
          <ul className="absolute right-0 z-10 mt-1 max-h-72 w-72 overflow-y-auto rounded-xl bg-surface p-2 text-ink shadow-slip ring-1 ring-rule lg:right-auto lg:left-0">
            {conversations.map((c) => (
              <li key={c.id}>
                <a href={`/genie?c=${c.id}`} className="block truncate rounded-lg px-3 py-2 hover:bg-well">
                  {c.title}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
