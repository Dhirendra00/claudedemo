// Pure, so both proxy.ts (which can't import server-only modules) and guards.ts use the same rule.

/** Better Auth stores several roles as a comma-separated list ("user,admin"); its admin plugin splits the same way. */
export function isAdmin(role: string | null | undefined) {
  return (role ?? "").split(",").includes("admin");
}
