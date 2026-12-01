"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { z } from "zod";
import { buttonStyles } from "@/components/ui/button-link";
import { Field } from "@/components/ui/field";
import { GoogleIcon } from "@/components/ui/icons";
import { authClient } from "@/lib/auth-client";
import { MIN_PASSWORD_LENGTH, signInSchema, signUpSchema } from "@/lib/validators/auth";

// Better Auth error codes → messages a shopper can act on.
const errorMessages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match. Check them and try again.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account with this email already exists. Sign in instead.",
  PASSWORD_TOO_SHORT: `Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`,
  INVALID_EMAIL: "Enter a valid email address.",
};

function toMessage(error: { code?: string; status?: number } | null | undefined) {
  if (error?.status === 429) return "Too many attempts. Wait a minute and try again.";
  return (error?.code && errorMessages[error.code]) || "Something went wrong. Please try again.";
}

/**
 * Validates a form with Zod, then runs the Better Auth call and sends the shopper on to `redirectTo`
 * (their account by default). `redirectTo` must already be checked with `safeRedirectPath` on the server.
 */
function useAuthForm<T>(
  schema: z.ZodType<T>,
  submit: (data: T) => Promise<{ error: { code?: string; status?: number } | null }>,
  redirectTo = "/account",
) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = schema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setPending(true);
    setError(null);
    const { error } = await submit(parsed.data);
    if (error) {
      setError(toMessage(error));
      setPending(false);
      return;
    }
    router.replace(redirectTo);
  }

  return { pending, error, handleSubmit };
}

export function SignInForm({ redirectTo }: { redirectTo: string }) {
  const { pending, error, handleSubmit } = useAuthForm(
    signInSchema,
    (data) => authClient.signIn.email(data),
    redirectTo,
  );

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
      <Field label="Email address" name="email" type="email" autoComplete="email" required />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      <FormError message={error} />
      <button type="submit" disabled={pending} className={`${buttonStyles("solid")} w-full`}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export function CreateAccountForm() {
  const { pending, error, handleSubmit } = useAuthForm(signUpSchema, (data) => authClient.signUp.email(data));

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
      <Field label="Full name" name="name" type="text" autoComplete="name" maxLength={100} required />
      <Field label="Email address" name="email" type="email" autoComplete="email" required />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        required
      />
      <FormError message={error} />
      <button type="submit" disabled={pending} className={`${buttonStyles("solid")} w-full`}>
        {pending ? "Creating account…" : "Create account"}
      </button>
    </form>
  );
}

type GoogleSignInProps = {
  label: string;
  /** Set when Google sends the shopper back after a failed or cancelled sign-in. */
  error?: boolean;
  /** Where to land after signing in; already checked with `safeRedirectPath` on the server. */
  redirectTo?: string;
};

/** Google button, its return error and the "or" divider above the email form. */
export function GoogleSignIn({ label, error, redirectTo = "/account" }: GoogleSignInProps) {
  const [pending, setPending] = useState(false);

  async function handleClick() {
    setPending(true);
    // Redirects the whole page to Google; Better Auth brings the shopper back to callbackURL.
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: redirectTo,
      errorCallbackURL: `/sign-in?${new URLSearchParams({ error: "google", redirect: redirectTo })}`,
    });
    if (error) setPending(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={pending}
        className="mt-6 flex h-12 w-full items-center justify-center gap-3 border border-line text-sm font-medium transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
      >
        <GoogleIcon />
        {pending ? "Redirecting to Google…" : label}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-sale">
          Google sign-in didn&rsquo;t finish. Try again, or use your email instead.
        </p>
      )}
      <div className="mt-6 flex items-center gap-4" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        <span className="eyebrow text-[0.625rem] text-muted">or</span>
        <span className="h-px flex-1 bg-line" />
      </div>
    </>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-sale">
      {message}
    </p>
  );
}
