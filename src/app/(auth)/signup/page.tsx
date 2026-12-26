import type { Metadata } from "next";
import { SignupForm } from "@/components/auth-forms";
import { AREAS } from "@/lib/areas";

export const metadata: Metadata = { title: "Create an account" };

export default function SignupPage() {
  return (
    <>
      <h1 className="mb-8 text-3xl">Create an account</h1>
      <SignupForm areas={AREAS} />
    </>
  );
}
