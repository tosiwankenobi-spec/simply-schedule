import { Capacitor, registerPlugin } from "@capacitor/core";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Native Google sign-in for the Android shell (prep, 2026-12-17).
 *
 * Flow: Android Credential Manager (GoogleSignInPlugin.java) returns a
 * Google ID token + raw nonce; the WebView exchanges it with Supabase
 * via signInWithIdToken. No browser session, no URL tokens, nothing
 * transferred between browser and WebView storage — this respects the
 * AGENTS.md rule that native return routes stay credential-free.
 *
 * It only activates when BOTH are true:
 *  1. the installed Android build registers the ChronosGoogleSignIn
 *     plugin (next native release), and
 *  2. VITE_GOOGLE_WEB_CLIENT_ID is set (the Google Cloud *Web* OAuth
 *     client ID — a public identifier, not a secret).
 * Until then `nativeGoogleSignInAvailable()` is false and the auth page
 * keeps today's honest email/Forgot-password guidance.
 *
 * Jeff steps (Google Cloud + Supabase + Play) are listed in
 * docs/native-google-signin.md.
 */

type ChronosGoogleSignInPlugin = {
  signIn(options: { serverClientId: string }): Promise<{
    idToken: string;
    nonce: string;
  }>;
};

const ChronosGoogleSignIn = registerPlugin<ChronosGoogleSignInPlugin>(
  "ChronosGoogleSignIn",
);

// Public Google Cloud Web OAuth client ID (not a secret), created
// 2026-12-17. VITE_GOOGLE_WEB_CLIENT_ID overrides it when set in the
// build environment (e.g. Lovable).
const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  "228847927993-ohdbbm5b8o08l0b9r79k52ceceki3kmg.apps.googleusercontent.com";

export function googleWebClientId(): string | null {
  const value = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined;
  return value && value.trim() ? value.trim() : DEFAULT_GOOGLE_WEB_CLIENT_ID;
}

export function nativeGoogleSignInAvailable(): boolean {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable("ChronosGoogleSignIn") &&
    googleWebClientId() !== null
  );
}

export type NativeGoogleResult =
  | { ok: true }
  | { ok: false; cancelled: boolean; message: string };

export async function signInWithGoogleNative(
  supabase: SupabaseClient,
): Promise<NativeGoogleResult> {
  const serverClientId = googleWebClientId();
  if (!nativeGoogleSignInAvailable() || !serverClientId) {
    return {
      ok: false,
      cancelled: false,
      message:
        "Google sign-in is not available in the Android app yet. Sign in with email below, or use Forgot password to set a password for your Google account email.",
    };
  }
  try {
    const { idToken, nonce } = await ChronosGoogleSignIn.signIn({ serverClientId });
    if (!idToken) {
      return { ok: false, cancelled: false, message: "Google sign-in failed. Please try again." };
    }
    const { error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: idToken,
      nonce,
    });
    if (error) {
      return {
        ok: false,
        cancelled: false,
        message: "Google sign-in failed. Please try again, or sign in with email below.",
      };
    }
    return { ok: true };
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    const cancelled = /cancel/i.test(text);
    return {
      ok: false,
      cancelled,
      message: cancelled
        ? "Google sign-in was cancelled."
        : "Google sign-in failed. Please try again, or sign in with email below.",
    };
  }
}
