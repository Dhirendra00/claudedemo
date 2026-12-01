import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GoogleSignIn, SignInForm } from "@/components/account/auth-forms";
import { AuthPage } from "@/components/account/auth-page";
import { TextLink } from "@/components/ui/button-link";
import { googleEnabled } from "@/lib/auth";
import { getCurrentUser } from "@/lib/guards";
import { safeRedirectPath } from "@/lib/validators/redirect";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your Racket Point Nepal account.",
  robots: { index: false, follow: true },
};

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);
  const redirectTo = safeRedirectPath(params.redirect);
  if (user) redirect(redirectTo);

  return (
    <AuthPage breadcrumb="Sign in" title="Sign in" intro="Welcome back. Sign in to check out and track your orders.">
      {googleEnabled && (
        <GoogleSignIn label="Continue with Google" error={params.error === "google"} redirectTo={redirectTo} />
      )}
      <SignInForm redirectTo={redirectTo} />
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        New to Racket Point Nepal?{" "}
        <TextLink href="/sign-up" className="ml-2 text-ink">
          Create an account
        </TextLink>
      </p>
    </AuthPage>
  );
}
