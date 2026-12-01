import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { AppError } from "@/lib/errors";
import { requireAdmin } from "@/lib/guards";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

// The real check: proxy.ts only redirects early. Reading the session makes this page render per request.
export default async function AdminPage() {
  const admin = await requireAdmin().catch((error: unknown) => {
    if (error instanceof AppError && error.code === "UNAUTHORIZED") redirect("/sign-in?redirect=/admin");
    if (error instanceof AppError && error.code === "FORBIDDEN") redirect("/");
    throw error;
  });

  return (
    <main className="flex-1">
      <div className="shell pt-4 pb-16 lg:pt-6 lg:pb-24">
        <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Admin" }]} />

        <header className="mt-8 max-w-2xl lg:mt-12">
          <p className="eyebrow text-muted">Admin</p>
          <h1 className="mt-3 font-display text-4xl leading-tight sm:text-5xl lg:text-6xl">Admin dashboard</h1>
          <p className="mt-4 text-sm text-muted sm:text-base">Signed in as {admin.name}</p>
        </header>
      </div>
    </main>
  );
}
