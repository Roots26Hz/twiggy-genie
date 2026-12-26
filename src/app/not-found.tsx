import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-24">
      <h1 className="text-3xl">That page is not on the menu</h1>
      <p className="mt-3 text-ink-2">The link may be old, or it belongs to another account.</p>
      <Link href="/genie" className="btn btn-primary mt-8">Go to Genie</Link>
    </main>
  );
}
