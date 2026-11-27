import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CreateAccountForm, GoogleSignIn } from "@/components/account/auth-forms";
import { AuthPage } from "@/components/account/auth-page";
import { TextLink } from "@/components/ui/button-link";
import { googleEnabled } from "@/lib/auth";
import { getCurrentUser } from "@/lib/guards";

export const metadata: Metadata = {
  title: "Create an account",
  description: "Create your Racket Point Nepal account.",
  robots: { index: false, follow: true },
};

export default async function SignUpPage() {
  if (await getCurrentUser()) redirect("/account");

  return (
    <AuthPage
      breadcrumb="Create an account"
      title="Create an account"
      intro="One account for checkout, order updates and your saved details. It takes less than a minute."
    >
      {googleEnabled && <GoogleSignIn label="Sign up with Google" />}
      <CreateAccountForm />
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        Already have an account?{" "}
        <TextLink href="/sign-in" className="ml-2 text-ink">
          Sign in
        </TextLink>
      </p>
    </AuthPage>
  );
}
