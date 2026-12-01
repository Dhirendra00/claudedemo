// Where to send someone after signing in. Only same-site paths are allowed, so a crafted
// `?redirect=` link can't bounce a shopper to another site (open redirect).

const FALLBACK = "/account";
const MAX_LENGTH = 512;
const BASE = "https://same-site.invalid";
const AUTH_PAGES = new Set(["/sign-in", "/sign-up"]);

export function safeRedirectPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_LENGTH) return FALLBACK;
  // A path must start with exactly one "/"; "//host" and "/\host" are read by browsers as another site.
  if (!value.startsWith("/") || value[1] === "/") return FALLBACK;
  // Backslashes count as "/" in URLs, and browsers drop tabs and newlines, so "/\t/host" becomes "//host".
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return FALLBACK;

  const url = new URL(value, BASE);
  if (url.origin !== BASE || AUTH_PAGES.has(url.pathname)) return FALLBACK;
  return value;
}
