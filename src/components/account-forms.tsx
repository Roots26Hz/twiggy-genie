"use client";

import { Check, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api";
import { dayAndTime } from "@/lib/format";
import { ALLERGENS, Field, FoodFields, PlaceFields, readFood, readPlace, type FieldErrors } from "./profile-fields";

interface Profile {
  name: string;
  phone: string | null;
  city: string;
  address: string;
  diet: string;
  allergens: string[];
  budget: number | null;
}

type Status = { kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string };

export function ProfileForm({ profile, areas }: { profile: Profile; areas: Record<string, string[]> }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const area = areas[profile.city]?.find((a) => profile.address.endsWith(`, ${a}, ${profile.city}`));
  const line = area ? profile.address.slice(0, -`, ${area}, ${profile.city}`.length) : profile.address;
  const tracked = profile.allergens.filter((a) => (ALLERGENS as readonly string[]).includes(a));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setStatus({ kind: "saving" });
    setErrors({});
    try {
      await api("/api/me", {
        method: "PATCH",
        body: { name: form.get("name"), phone: String(form.get("phone") ?? "").trim() || null, ...readPlace(form), ...readFood(form) },
      });
      setStatus({ kind: "saved" });
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError) setErrors(Object.fromEntries(error.fields.map((f) => [f.field.split(".")[0]!, f.message])));
      setStatus({ kind: "error", message: error instanceof ApiError ? error.message : "Could not save. Try again." });
    }
  }

  return (
    <form onSubmit={save} onChange={() => setStatus({ kind: "idle" })} className="space-y-8">
      <FoodFields diet={profile.diet} allergens={tracked} other={profile.allergens.filter((a) => !tracked.includes(a)).join(", ")} budget={profile.budget} errors={errors} />
      <PlaceFields areas={areas} city={profile.city} area={area} addressLine={line} errors={errors} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" name="name" autoComplete="name" defaultValue={profile.name} required error={errors.name} />
        <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" defaultValue={profile.phone ?? ""} error={errors.phone} />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn btn-primary" disabled={status.kind === "saving"}>
          {status.kind === "saving" ? "Saving" : "Save changes"}
        </button>
        <p role="status" className={`text-sm ${status.kind === "error" ? "font-medium text-accent-deep" : "text-muted"}`}>
          {status.kind === "saved" ? "Saved. Genie will use this from now on." : status.kind === "error" ? status.message : ""}
        </p>
      </div>
    </form>
  );
}

export interface TokenRow {
  id: string;
  name: string;
  hint: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
}

export function CopyBlock({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-2 rounded-lg bg-well p-3">
      <code className="min-w-0 flex-1 font-mono text-sm break-all">{text}</code>
      <button
        type="button"
        aria-label={copied ? "Copied" : `Copy ${label}`}
        className="grid size-9 shrink-0 place-items-center rounded-md hover:bg-rule"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check className="size-4" strokeWidth={1.75} aria-hidden /> : <Copy className="size-4" strokeWidth={1.75} aria-hidden />}
      </button>
    </div>
  );
}

export function Tokens({ initial, mcpUrl }: { initial: TokenRow[]; mcpUrl: string }) {
  const [tokens, setTokens] = useState(initial);
  const [fresh, setFresh] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<void>) {
    setPending(key);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-1.5 text-sm font-semibold">Server address</p>
        <CopyBlock text={mcpUrl} label="server address" />
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = String(new FormData(form).get("tokenName"));
          void run("create", async () => {
            const { token, ...row } = await api<TokenRow & { token: string }>("/api/tokens", { method: "POST", body: { name } });
            setFresh(token);
            setTokens((t) => [row, ...t]);
            form.reset();
          });
        }}
      >
        <div className="min-w-52 flex-1">
          <Field label="Which assistant is this for?" name="tokenName" placeholder="Cursor on my laptop" maxLength={40} required />
        </div>
        <button className="btn btn-primary min-h-11" disabled={pending === "create"}>
          {pending === "create" ? "Creating" : "Create token"}
        </button>
      </form>
      {problem && (
        <p role="alert" className="rounded-lg bg-error-soft p-3 text-sm">
          {problem}
        </p>
      )}
      {fresh && (
        <div className="enter space-y-4 rounded-xl bg-marigold-soft p-4">
          <p className="font-semibold">Copy this now. It will not be shown again.</p>
          <CopyBlock text={fresh} label="token" />
          <div>
            <p className="mb-1.5 text-sm">For Claude Code, run:</p>
            <CopyBlock text={`claude mcp add --transport http twiggy ${mcpUrl} --header "Authorization: Bearer ${fresh}"`} label="command" />
          </div>
        </div>
      )}
      {tokens.length === 0 ? (
        <p className="text-sm text-muted">No tokens yet. Create one to order from Claude, Cursor or MCP Inspector.</p>
      ) : (
        <ul className="divide-y divide-rule border-y border-rule">
          {tokens.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{t.name}</p>
                <p className="text-sm text-muted" suppressHydrationWarning>
                  Ends in {t.hint}. {t.last_used_at ? `Last used ${dayAndTime(t.last_used_at)}` : "Not used yet"}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-quiet"
                disabled={pending === t.id}
                onClick={() =>
                  run(t.id, async () => {
                    await api(`/api/tokens/${t.id}`, { method: "DELETE" });
                    setTokens((all) => all.filter((x) => x.id !== t.id));
                    setFresh(null);
                  })
                }
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
