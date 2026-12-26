import type { Metadata } from "next";
import Link from "next/link";
import credits from "@/lib/photo-credits.json";

export const metadata: Metadata = { title: "Photo credits" };

export default function CreditsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <Link href="/" className="font-display text-xl">
        Twiggy Genie
      </Link>
      <h1 className="mt-10 text-3xl">Photo credits</h1>
      <p className="mt-3 max-w-[60ch] text-ink-2">Photos come from Wikimedia Commons. Each shows the kind of dish, not a restaurant&apos;s own plate. They were resized and cropped.</p>
      <ul className="mt-8 divide-y divide-rule border-y border-rule">
        {credits.map((c) => (
          <li key={c.slug} className="grid gap-x-6 gap-y-1 py-3 text-sm sm:grid-cols-[1fr_1.4fr_auto]">
            <span className="font-semibold">{c.dish}</span>
            <a href={c.page} className="link min-w-0 break-words" rel="noreferrer">
              {c.author}
            </a>
            {c.license_url ? (
              <a href={c.license_url} className="link" rel="noreferrer">
                {c.license}
              </a>
            ) : (
              <span>{c.license}</span>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
