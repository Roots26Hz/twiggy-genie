import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <div className="max-w-sm">
      <h1 className="mb-8 text-3xl">Log in</h1>
      <LoginForm />
    </div>
  );
}
