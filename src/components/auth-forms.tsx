"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api";
import { Field, FoodFields, PlaceFields, readFood, readPlace, type FieldErrors } from "./profile-fields";

function useSubmit(path: string, read: (form: FormData) => unknown) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setProblem(null);
    setErrors({});
    try {
      await api(path, { method: "POST", body: read(form) });
      router.push("/genie");
      router.refresh();
    } catch (error) {
      setPending(false);
      if (!(error instanceof ApiError)) return setProblem("Something went wrong. Try again.");
      setErrors(Object.fromEntries(error.fields.map((f) => [f.field.split(".")[0]!, f.message])));
      setProblem(error.message);
    }
  }
  return { pending, problem, errors, onSubmit };
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="rounded-lg bg-error-soft p-3 text-sm font-medium">
      {text}
    </p>
  ) : null;
}

export function LoginForm() {
  const { pending, problem, errors, onSubmit } = useSubmit("/api/auth/login", (f) => ({ email: f.get("email"), password: f.get("password") }));
  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <Problem text={problem} />
      <Field label="Email" name="email" type="email" autoComplete="email" required error={errors.email} />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required error={errors.password} />
      <button className="btn btn-primary w-full" disabled={pending}>
        {pending ? "Logging in" : "Log in"}
      </button>
      <p className="text-sm text-ink-2">
        New here?{" "}
        <Link href="/signup" className="link font-semibold">
          Create an account
        </Link>
      </p>
    </form>
  );
}

export function SignupForm({ areas }: { areas: Record<string, string[]> }) {
  const { pending, problem, errors, onSubmit } = useSubmit("/api/auth/signup", (f) => ({
    name: f.get("name"),
    email: f.get("email"),
    password: f.get("password"),
    ...readPlace(f),
    ...readFood(f),
  }));
  return (
    <form onSubmit={onSubmit} className="space-y-10">
      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" name="name" autoComplete="name" required error={errors.name} />
        <Field label="Email" name="email" type="email" autoComplete="email" required error={errors.email} />
        <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={8} required error={errors.password} hint="At least 8 characters" />
      </section>
      <section>
        <h2 className="mb-4 text-xl">Where should food go?</h2>
        <PlaceFields areas={areas} errors={errors} />
      </section>
      <section>
        <h2 className="mb-4 text-xl">How do you eat?</h2>
        <FoodFields errors={errors} />
      </section>
      <div className="space-y-4">
        <Problem text={problem} />
        <button className="btn btn-primary w-full sm:w-auto" disabled={pending}>
          {pending ? "Creating your account" : "Create account"}
        </button>
        <p className="text-sm text-ink-2">
          Already have one?{" "}
          <Link href="/login" className="link font-semibold">
            Log in
          </Link>
        </p>
      </div>
    </form>
  );
}
