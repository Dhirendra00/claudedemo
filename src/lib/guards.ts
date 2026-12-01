import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { isAdmin } from "@/lib/roles";

/** The signed-in user, or null. Cached so a page and its layout share one session lookup. */
export const getCurrentUser = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new AppError("UNAUTHORIZED", "Please sign in.");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (!isAdmin(user.role)) throw new AppError("FORBIDDEN", "You don't have access to that.");
  return user;
}
