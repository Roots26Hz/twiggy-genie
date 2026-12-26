import type { UIMessage } from "ai";

/** What the chat stream carries besides text and tool calls. Shared by server and browser. */
export type GenieData = {
  /** The assistant is waiting for a yes. `stage` 2 is the extra check above ₹2,000. */
  confirm: { stage: 1 | 2; total: number };
  /** Which engine answered. "basic" means every AI quota was used up. */
  engine: { mode: "ai" | "basic"; models?: string[]; requests?: number; input_tokens?: number; output_tokens?: number };
  conversation: { id: string };
};

export type GenieMessage = UIMessage<never, GenieData>;
