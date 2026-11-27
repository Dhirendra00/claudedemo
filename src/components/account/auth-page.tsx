import type { ReactNode } from "react";
import { Breadcrumb } from "@/components/ui/breadcrumb";

type AuthPageProps = {
  breadcrumb: string;
  title: string;
  intro: string;
  children: ReactNode;
};

/** Shared frame for the sign-in and sign-up pages. */
export function AuthPage({ breadcrumb, title, intro, children }: AuthPageProps) {
  return (
    <main className="flex-1">
      <div className="shell pt-4 pb-16 lg:pt-6 lg:pb-24">
        <Breadcrumb items={[{ label: "Home", href: "/" }, { label: breadcrumb }]} />
        <div className="mx-auto mt-8 max-w-md lg:mt-12">
          <p className="eyebrow text-muted">Account</p>
          <h1 className="mt-3 font-display text-4xl leading-tight sm:text-5xl">{title}</h1>
          <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">{intro}</p>
          {children}
        </div>
      </div>
    </main>
  );
}
