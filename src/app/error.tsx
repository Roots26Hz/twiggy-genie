"use client";

export default function ErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-24">
      <h1 className="text-3xl">Something went wrong</h1>
      <p className="mt-3 text-ink-2">Your cart is saved. Try again in a moment.</p>
      <button type="button" className="btn btn-primary mt-8" onClick={() => retry()}>Try again</button>
    </main>
  );
}
