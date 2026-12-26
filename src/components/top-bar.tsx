"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useCart } from "./cart-context";

const LINKS = [
  { href: "/genie", label: "Genie" },
  { href: "/restaurants", label: "Restaurants" },
  { href: "/orders", label: "Orders" },
  { href: "/account", label: "Account" },
];

export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="font-display text-xl whitespace-nowrap">
      Twiggy Genie
    </Link>
  );
}

export function TopBar({ place }: { place: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const { cart } = useCart();
  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/");
    router.refresh();
  }
  return (
    <header className="sticky top-0 z-20 border-b border-rule bg-paper">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 px-4 sm:h-16 sm:flex-nowrap sm:px-6">
        <div className="py-3 sm:py-0">
          <Wordmark href="/genie" />
        </div>
        <p className="ml-auto max-w-[45vw] truncate text-sm text-muted sm:order-3 sm:max-w-64">{place}</p>
        <nav aria-label="Main" className="order-3 -mx-2 flex w-full sm:gap-1 sm:order-2 sm:mx-0 sm:w-auto">
          {LINKS.map(({ href, label }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`border-b-2 px-2 py-2.5 text-[0.9375rem] sm:px-3 sm:py-[19px] ${active ? "border-accent font-semibold" : "border-transparent text-ink-2 hover:text-ink"}`}
              >
                {label}
                {href === "/genie" && cart.item_count > 0 && !active && <span className="ml-1 text-sm text-muted tabular-nums sm:ml-1.5">({cart.item_count})</span>}
              </Link>
            );
          })}
          <button type="button" onClick={logout} className="ml-auto px-1 text-sm whitespace-nowrap text-muted hover:text-ink sm:ml-2 sm:px-2">
            Log out
          </button>
        </nav>
      </div>
    </header>
  );
}
