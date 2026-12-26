import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProfileForm, Tokens } from "@/components/account-forms";
import { AREAS } from "@/lib/areas";
import { appUrl } from "@/server/agent/mcp-client";
import { listApiTokens } from "@/server/auth/accounts";
import { getDb } from "@/server/db/client";
import { publicProfile } from "@/server/domain/profile";
import { currentUser } from "@/server/http/api";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const tokens = await listApiTokens(await getDb(), user.id);
  return (
    <main className="mx-auto grid max-w-6xl gap-x-16 gap-y-16 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <section>
        <h1 className="mb-2 text-3xl">Your food profile</h1>
        <p className="mb-8 max-w-[56ch] text-ink-2">Every search, cart and order is checked against this, whether you use Genie or another assistant.</p>
        <ProfileForm profile={publicProfile(user)} areas={AREAS} />
      </section>
      <section id="connect">
        <h2 className="mb-2 text-2xl">Connect your assistant</h2>
        <p className="mb-8 max-w-[52ch] text-ink-2">Order from any assistant that supports MCP. A token acts as you, so revoke it if you stop using it.</p>
        <Tokens initial={tokens} mcpUrl={`${appUrl()}/mcp`} />
      </section>
    </main>
  );
}
