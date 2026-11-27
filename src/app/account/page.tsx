import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountOverview } from "@/components/account/account-overview";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { getCurrentUser } from "@/lib/guards";

export const metadata: Metadata = {
  title: "Account",
  description: "Your Racket Point Nepal account.",
  robots: { index: false, follow: true },
};

// Reading the session uses request headers, so this page renders on every request.
export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const firstName = user.name.split(" ")[0];

  return (
    <main className="flex-1">
      <div className="shell pt-4 pb-16 lg:pt-6 lg:pb-24">
        <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Account" }]} />

        <header className="mt-8 max-w-2xl lg:mt-12">
          <p className="eyebrow text-muted">Your account</p>
          <h1 className="mt-3 font-display text-4xl leading-tight sm:text-5xl lg:text-6xl">Hello, {firstName}</h1>
        </header>

        <AccountOverview
          user={{ name: user.name, email: user.email, createdAt: new Date(user.createdAt).toISOString() }}
        />
      </div>
    </main>
  );
}
