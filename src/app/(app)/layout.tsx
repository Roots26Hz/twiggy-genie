import { redirect } from "next/navigation";
import { CartProvider } from "@/components/cart-context";
import { TopBar } from "@/components/top-bar";
import type { Cart } from "@/lib/types";
import { getDb } from "@/server/db/client";
import { viewCart } from "@/server/domain/cart";
import { currentUser } from "@/server/http/api";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const cart = (await viewCart(await getDb(), user)) as Cart;
  return (
    <CartProvider initial={cart}>
      <TopBar place={user.address} />
      {children}
    </CartProvider>
  );
}
