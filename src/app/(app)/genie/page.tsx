import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { GenieScreen } from "@/components/genie-screen";
import type { SearchResult } from "@/lib/types";
import { listConversations, loadMessages, ownConversation } from "@/server/agent/conversations";
import { getDb } from "@/server/db/client";
import { listOrders } from "@/server/domain/orders";
import { searchRestaurants } from "@/server/domain/search";
import { currentUser } from "@/server/http/api";

export const metadata: Metadata = { title: "Genie" };

export default async function GeniePage({ searchParams }: PageProps<"/genie">) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { c, review } = await searchParams;
  const db = await getDb();
  const id = z.uuid().safeParse(c).data;
  const conversation = id ? await ownConversation(db, user.id, id).catch(() => null) : null;
  const [messages, conversations, nearby, orders] = await Promise.all([
    conversation ? loadMessages(db, conversation.id) : [],
    listConversations(db, user.id),
    searchRestaurants(db, user, { sort: "rating", limit: 8 }),
    listOrders(db, user, 1),
  ]);
  const nearbyDishes = [...new Set(nearby.restaurants.flatMap((r) => r.dishes.slice(0, 1)).map((d) => d.name.replace(/ \(\w+\)$/, "")))];
  const starters = [
    ...(orders.length ? ["Get me my usual"] : []),
    "Something spicy under ₹300 in 30 minutes",
    "Kuch teekha mangwao 300 ke andar",
    // Real dishes from this diner's city, so a suggestion never leads to "not sold here".
    ...nearbyDishes.slice(0, orders.length ? 1 : 2).map((name, i) => (i ? `${name}, please` : `${name} for two`)),
  ];
  return (
    <GenieScreen
      key={conversation?.id ?? "new"}
      conversationId={conversation?.id ?? null}
      initialMessages={messages}
      conversations={conversations.map(({ id, title }) => ({ id, title }))}
      nearby={nearby as SearchResult}
      starters={starters}
      reviewOnOpen={review === "1"}
    />
  );
}
