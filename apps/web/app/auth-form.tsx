"use client";

import { Boxes, CircleAlert, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

type Mode = "login" | "register";

async function responseError(response: Response) {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return body.error ?? "The request could not be completed.";
}

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRegister = mode === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRegister
            ? {
                displayName: form.get("displayName"),
                organizationName: form.get("organizationName"),
                email: form.get("email"),
                password: form.get("password"),
              }
            : {
                email: form.get("email"),
                password: form.get("password"),
              },
        ),
      });
      if (!response.ok) throw new Error(await responseError(response));
      router.push("/");
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Something went wrong.",
      );
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-paper text-ink">
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-12 sm:px-8">
        <Link
          className="mb-8 flex items-center gap-3 self-start"
          href="/"
          aria-label="Stockflow home"
        >
          <span className="grid size-9 place-items-center rounded-lg bg-leaf text-paper">
            <Boxes size={19} aria-hidden="true" />
          </span>
          <span className="text-lg font-semibold">stockflow</span>
        </Link>

        <section className="rounded-xl border border-ink/10 bg-paper p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold">
            {isRegister ? "Create your workspace" : "Welcome back"}
          </h1>
          <p className="mt-2 text-sm text-ink/60">
            {isRegister
              ? "Set up an organization and start tracking inventory."
              : "Sign in to manage your organization's inventory."}
          </p>

          {error && (
            <div
              className="mt-5 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-sm"
              role="alert"
            >
              <CircleAlert
                className="mt-0.5 shrink-0"
                size={16}
                aria-hidden="true"
              />
              <p>{error}</p>
            </div>
          )}

          <form className="mt-6 space-y-4" onSubmit={submit}>
            {isRegister && (
              <>
                <label className="block text-sm font-medium">
                  Your name
                  <input
                    className="mt-1.5 h-11 w-full rounded-lg border border-ink/15 bg-transparent px-3 font-normal"
                    name="displayName"
                    maxLength={80}
                    autoComplete="name"
                    required
                    autoFocus
                  />
                </label>
                <label className="block text-sm font-medium">
                  Organization name
                  <input
                    className="mt-1.5 h-11 w-full rounded-lg border border-ink/15 bg-transparent px-3 font-normal"
                    name="organizationName"
                    maxLength={120}
                    autoComplete="organization"
                    required
                  />
                </label>
              </>
            )}
            <label className="block text-sm font-medium">
              Email
              <input
                className="mt-1.5 h-11 w-full rounded-lg border border-ink/15 bg-transparent px-3 font-normal"
                name="email"
                type="email"
                maxLength={254}
                autoComplete="email"
                required
                autoFocus={!isRegister}
              />
            </label>
            <label className="block text-sm font-medium">
              Password
              <input
                className="mt-1.5 h-11 w-full rounded-lg border border-ink/15 bg-transparent px-3 font-normal"
                name="password"
                type="password"
                minLength={isRegister ? 8 : undefined}
                maxLength={200}
                autoComplete={isRegister ? "new-password" : "current-password"}
                required
              />
            </label>
            {isRegister && (
              <p className="text-xs text-ink/60">
                Use at least 8 characters for your password.
              </p>
            )}
            <button
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-leaf px-4 text-sm font-semibold text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
              disabled={busy}
              type="submit"
            >
              {busy && (
                <LoaderCircle
                  size={16}
                  className="animate-spin"
                  aria-hidden="true"
                />
              )}
              {isRegister ? "Create account" : "Sign in"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-ink/60">
            {isRegister ? "Already have an account? " : "New to Stockflow? "}
            <Link
              className="font-medium text-leaf hover:underline"
              href={isRegister ? "/login" : "/register"}
            >
              {isRegister ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
