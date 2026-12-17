import { safeAuthNext } from "./google-auth-return";

/**
 * All auth destinations go through safeAuthNext (the browser-safe Google
 * return helper) so verification and recovery links reject the same
 * cross-origin, backslash, control-character, and /auth-loop destinations
 * as every other auth redirect. The previous local regex only rejected
 * protocol-relative URLs, so values like "/\attacker.example" or "/auth"
 * itself slipped into the emailed link.
 */
export function buildEmailVerificationRedirect(origin: string, next?: string): string {
  const redirect = new URL("/auth", origin);
  redirect.searchParams.set("verified", "1");
  const safeNext = safeAuthNext(next);
  if (safeNext) redirect.searchParams.set("next", safeNext);
  return redirect.toString();
}

/**
 * Password-recovery return URL. Preserves a safe `next` destination so a
 * user who was headed somewhere specific (e.g. an OAuth consent page)
 * still lands there after setting a new password, instead of losing the
 * destination when the reset link drops them back on /auth.
 */
export function buildPasswordRecoveryRedirect(origin: string, next?: string): string {
  const redirect = new URL("/auth", origin);
  const safeNext = safeAuthNext(next);
  if (safeNext) redirect.searchParams.set("next", safeNext);
  return redirect.toString();
}

export function readAuthRedirectError(search: string, hash: string): string | null {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const description =
    searchParams.get("error_description") ||
    hashParams.get("error_description") ||
    searchParams.get("error") ||
    hashParams.get("error");

  return description?.replaceAll("+", " ").trim() || null;
}

/**
 * Supabase password-recovery links return to /auth with type=recovery in the
 * URL fragment (implicit flow) or query. The recovery session makes
 * getUser() return a user immediately, so the auth page must not treat that
 * as a normal signed-in visit and navigate away before the user can set a
 * new password.
 */
export function isPasswordRecoveryRedirect(search: string, hash: string): boolean {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  return searchParams.get("type") === "recovery" || hashParams.get("type") === "recovery";
}
