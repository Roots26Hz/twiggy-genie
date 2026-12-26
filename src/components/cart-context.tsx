"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { api, ApiError } from "@/lib/api";
import type { Cart } from "@/lib/types";

type Problem = { message: string; dishId?: string; code: string } | null;

interface CartValue {
  cart: Cart;
  setCart: (cart: Cart) => void;
  refresh: () => Promise<void>;
  /** The dish being changed, so its button can show progress. */
  busy: string | null;
  problem: Problem;
  dismiss: () => void;
  change: (dishId: string, quantity: number, mode?: "add" | "set", replace?: boolean) => Promise<boolean>;
  clear: () => Promise<void>;
}

const CartContext = createContext<CartValue | null>(null);

export function useCart(): CartValue {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart needs CartProvider");
  return value;
}

export function CartProvider({ initial, children }: { initial: Cart; children: ReactNode }) {
  const [cart, setCart] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem>(null);

  const run = useCallback(async (key: string, dishId: string | undefined, request: () => Promise<Cart>) => {
    setBusy(key);
    setProblem(null);
    try {
      setCart(await request());
      return true;
    } catch (error) {
      const known = error instanceof ApiError;
      setProblem({ message: known ? error.message : "Something went wrong. Try again.", code: known ? error.code : "INTERNAL", dishId });
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const value = useMemo<CartValue>(
    () => ({
      cart,
      setCart,
      busy,
      problem,
      dismiss: () => setProblem(null),
      refresh: async () => {
        await run("refresh", undefined, () => api<Cart>("/api/cart"));
      },
      change: (dishId, quantity, mode = "add", replace = false) =>
        run(dishId, dishId, () =>
          api<Cart>("/api/cart", { method: "POST", body: { dish_id: dishId, quantity, mode, ...(replace ? { replace_cart: true } : {}) } }),
        ),
      clear: async () => {
        await run("clear", undefined, () => api<Cart>("/api/cart", { method: "DELETE" }));
      },
    }),
    [cart, busy, problem, run],
  );
  return <CartContext value={value}>{children}</CartContext>;
}
