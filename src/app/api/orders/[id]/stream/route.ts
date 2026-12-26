import { trackOrder } from "@/server/domain/orders";
import { userRoute } from "@/server/http/api";

export const maxDuration = 60;
/** Ends before the platform limit. EventSource reconnects on its own and picks up the current status. */
const STREAM_MS = 50_000;

export const GET = userRoute<{ id: string }>(async ({ db, user, params, request }) => {
  // Ownership is checked before the stream opens, so a wrong id is a normal 404.
  let order = await trackOrder(db, user, params.id);
  const encoder = new TextEncoder();
  const endsAt = Date.now() + STREAM_MS;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (chunk: string) => controller.enqueue(encoder.encode(chunk));
      try {
        send(`retry: 1000\nevent: status\ndata: ${JSON.stringify(order)}\n\n`);
        while (!order.is_final && !request.signal.aborted && Date.now() < endsAt) {
          const wait = order.next_update_at ? Date.parse(order.next_update_at) - Date.now() + 150 : 5000;
          // Wake at least every 5s to notice a cancellation made elsewhere.
          await new Promise((resolve) => setTimeout(resolve, Math.min(Math.max(wait, 250), 5000)));
          const next = await trackOrder(db, user, params.id);
          send(next.status !== order.status ? `event: status\ndata: ${JSON.stringify(next)}\n\n` : ": keep-alive\n\n");
          order = next;
        }
      } catch (error) {
        if (!request.signal.aborted) console.error("[order stream]", error);
      } finally {
        try {
          controller.close();
        } catch {
          // The client already disconnected.
        }
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform" },
  });
});
