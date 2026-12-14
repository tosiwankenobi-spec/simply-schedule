const SAFE_NEXT_PATH = /^\/(?!\/)/;

export function buildEmailVerificationRedirect(origin: string, next?: string): string {
  const redirect = new URL("/auth", origin);
  redirect.searchParams.set("verified", "1");
  if (next && SAFE_NEXT_PATH.test(next)) redirect.searchParams.set("next", next);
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
