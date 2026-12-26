import Link from "next/link";
import { redirect } from "next/navigation";
import { DishPhoto } from "@/components/dish-bits";
import { currentUser } from "@/server/http/api";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await currentUser()) redirect("/genie");
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,38%)]">
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-8 sm:py-12">
        <Link href="/" className="font-display text-xl">
          Twiggy Genie
        </Link>
        <div className="mt-12">{children}</div>
      </main>
      <div className="relative hidden bg-marigold lg:block">
        <DishPhoto name="Veg Thali" large eager className="sticky top-0 h-dvh w-full" />
      </div>
    </div>
  );
}
