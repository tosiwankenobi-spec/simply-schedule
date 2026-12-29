import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { CalendarDays, CheckCircle2, Eye, EyeOff, Mail, ShieldCheck, Sparkles } from "lucide-react";
import {
  buildEmailVerificationRedirect,
  buildPasswordRecoveryRedirect,
  isPasswordRecoveryRedirect,
  readAuthRedirectError,
} from "@/lib/auth-verification";
import { Capacitor } from "@capacitor/core";
import { googleReturnUrl, safeAuthNext } from "@/lib/google-auth-return";
import {
  nativeGoogleSignInAvailable,
  signInWithGoogleNative,
} from "@/lib/native-google-signin";

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { next?: string; verified?: boolean } => {
    const next = safeAuthNext(s.next);
    return {
      ...(next ? { next } : {}),
      ...(s.verified === "1" || s.verified === true ? { verified: true } : {}),
    };
  },
  component: AuthPage,
  head: () => ({
    meta: [
      { title: "Sign in · Chronos-V" },
      { name: "robots", content: "noindex, nofollow" },
      {
        name: "description",
        content: "Sign in or create your private Chronos-V planning account.",
      },
      { property: "og:title", content: "Sign in · Chronos-V" },
      { property: "og:description", content: "Sign in to your private Chronos-V planning account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const AUTH_FEATURES = [
  {
    icon: CalendarDays,
    title: "One calm timeline",
    description: "Appointments, tasks, routines, and shared commitments in one place.",
  },
  {
    icon: Sparkles,
    title: "A realistic daily plan",
    description: "Flexible work is fitted around the commitments that cannot move.",
  },
  {
    icon: ShieldCheck,
    title: "Private by design",
    description: "You choose every connection and keep control of imported data.",
  },
] as const;

function AuthPage() {
  const navigate = useNavigate();
  const { next, verified } = Route.useSearch();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  // Google OAuth through the Lovable broker signs in the external browser,
  // not this WebView. Native Google sign-in (Credential Manager +
  // Supabase signInWithIdToken, see docs/native-google-signin.md) only
  // activates when the installed Android build registers the plugin and
  // VITE_GOOGLE_WEB_CLIENT_ID is set; until then the app honestly offers
  // email sign-in (Google-account users can set a password via Forgot
  // password) instead of stranding users on a broken button.
  const [isNativeApp] = useState(() => Capacitor.isNativePlatform());
  const [nativeGoogleAvailable] = useState(() => nativeGoogleSignInAvailable());
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState(
    verified ? "Email verified. Sign in to continue." : null,
  );

  const goNext = () => {
    if (next) window.location.href = next;
    else navigate({ to: "/app" });
  };

  useEffect(() => {
    let active = true;
    const recoveryRedirect = isPasswordRecoveryRedirect(
      window.location.search,
      window.location.hash,
    );
    if (recoveryRedirect) {
      setRecoveryMode(true);
      setVerificationNotice(null);
    }
    const redirectError = readAuthRedirectError(window.location.search, window.location.hash);
    if (redirectError) {
      setAuthError(redirectError);
      setVerificationNotice(null);
      setMode("signin");
    }

    const continueAfterVerification = () => {
      if (!active) return;
      if (next) window.location.href = next;
      else navigate({ to: "/app" });
    };

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        setAuthError(null);
        setVerificationNotice(null);
        setPendingEmail(null);
      }
      if (event === "SIGNED_IN" && verified) {
        window.setTimeout(continueAfterVerification, 0);
      }
    });

    // A recovery link creates a session before the new password is set.
    // Navigating away here would discard the reset form, so only
    // auto-continue for ordinary signed-in / verified visits.
    if (!recoveryRedirect) {
      void supabase.auth.getUser().then(({ data }) => {
        if (data.user && active) continueAfterVerification();
      });
    }

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [navigate, next, verified]);

  const emailVerificationRedirect = () =>
    buildEmailVerificationRedirect(window.location.origin, next);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setAuthError(null);
    try {
      if (mode === "signup") {
        const normalizedEmail = email.trim();
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: emailVerificationRedirect(),
          },
        });
        if (error) throw error;
        if (data.user && (data.user.identities?.length ?? 0) === 0) {
          // Supabase returns an identity-less user (and sends no email) when the
          // email is already registered. Say so instead of promising an email.
          setAuthError(
            "An account with this email already exists. Sign in, or use Forgot password below.",
          );
          setMode("signin");
          return;
        }
        if (!data.session) {
          setPendingEmail(normalizedEmail);
          setPassword("");
          toast.success("Verification email sent");
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      }
      goNext();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Authentication failed";
      setAuthError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    if (!pendingEmail) return;
    setLoading(true);
    setAuthError(null);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: pendingEmail,
        options: { emailRedirectTo: emailVerificationRedirect() },
      });
      if (error) throw error;
      toast.success("A new verification email is on its way");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not resend verification email";
      setAuthError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      setAuthError("Enter your email above first, then choose Forgot password.");
      return;
    }
    setLoading(true);
    setAuthError(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        // Preserve the safe destination through the reset round-trip;
        // dropping it stranded users on /app after setting a password.
        redirectTo: buildPasswordRecoveryRedirect(window.location.origin, next),
      });
      if (error) throw error;
      toast.success("If an account exists for that email, a password reset link is on its way");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not send password reset email";
      setAuthError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSetNewPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setAuthError(null);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setRecoveryMode(false);
      setPassword("");
      toast.success("Password updated. You are signed in.");
      goNext();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not update password";
      setAuthError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    if (isNativeApp) {
      if (!nativeGoogleAvailable) {
        setAuthError(
          "Google sign-in is not available in the Android app yet. Sign in with email below, or use Forgot password to set a password for your Google account email.",
        );
        return;
      }
      setLoading(true);
      setAuthError(null);
      try {
        const result = await signInWithGoogleNative(supabase);
        if (!result.ok) {
          if (!result.cancelled) {
            setAuthError(result.message);
            toast.error("Google sign-in failed");
          }
          return;
        }
        goNext();
      } finally {
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    setAuthError(null);
    try {
      if (next) sessionStorage.setItem("chronos-google-next", next);
      else sessionStorage.removeItem("chronos-google-next");
      const result = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: googleReturnUrl(window.location.origin, false),
      });
      if (result.error) {
        setAuthError("Google sign-in failed. Please try again.");
        toast.error("Google sign-in failed");
        return;
      }
      if (result.redirected) return;
      goNext();
    } catch {
      // A thrown broker/network error previously escaped unhandled and left
      // every button stuck in the loading state with no explanation.
      setAuthError("Google sign-in failed. Please try again, or sign in with email below.");
      toast.error("Google sign-in failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleMicrosoft() {
    setLoading(true);
    setAuthError(null);
    try {
      // Same return page and saved destination as Google: the return helper
      // validates the destination, so both providers reject unsafe redirects.
      if (next) sessionStorage.setItem("chronos-google-next", next);
      else sessionStorage.removeItem("chronos-google-next");
      const result = await lovable.auth.signInWithOAuth("microsoft", {
        redirect_uri: googleReturnUrl(window.location.origin, false),
      });
      if (result.error) {
        setAuthError("Microsoft sign-in failed. Please try again.");
        toast.error("Microsoft sign-in failed");
        return;
      }
      if (result.redirected) return;
      goNext();
    } catch {
      setAuthError("Microsoft sign-in failed. Please try again, or sign in with email below.");
      toast.error("Microsoft sign-in failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main id="main-content" tabIndex={-1} className="relative min-h-screen outline-none overflow-hidden bg-ink lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(430px,0.92fr)]">
      <section className="relative hidden min-h-screen flex-col justify-between overflow-hidden px-14 py-12 text-paper lg:flex">
        <div className="pointer-events-none absolute -left-32 top-1/4 h-80 w-80 rounded-full bg-accent/15 blur-3xl" />
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-leaf/15 blur-3xl" />

        <div className="relative flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper/10 ring-1 ring-paper/15">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
          </span>
          <div>
            <p className="font-serif text-xl leading-none">Chronos-V</p>
            <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-paper/45">
              Life, intelligently timed
            </p>
          </div>
        </div>

        <div className="relative my-12 max-w-2xl lg:my-16">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold">
            Your intelligent schedule
          </p>
          <h1 className="mt-4 max-w-xl font-serif text-4xl leading-[1.05] sm:text-5xl lg:text-6xl">
            Make space for the life you actually want to live.
          </h1>
          <p className="mt-5 max-w-xl text-sm leading-relaxed text-paper/60 sm:text-base">
            Chronos-V brings every commitment together, builds a plan that fits reality, and helps
            the day recover when life changes.
          </p>

          <div className="mt-8 hidden gap-3 sm:grid lg:grid-cols-3">
            {AUTH_FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="rounded-2xl border border-paper/10 bg-paper/5 p-4"
                >
                  <Icon className="h-5 w-5 text-gold" />
                  <p className="mt-3 text-sm font-medium">{feature.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-paper/50">
                    {feature.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <p className="relative text-xs leading-relaxed text-paper/40">
          Your connected sources remain under your control. Pause access or delete imported copies
          whenever you choose.
        </p>
      </section>

      <section className="verolane-wash relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-8 sm:px-8 lg:px-12">
        <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
        <div className="relative mx-auto w-full max-w-md rounded-3xl border border-border/80 bg-card/95 p-6 shadow-[0_30px_80px_rgba(0,46,40,0.13)] sm:p-8">
          <div className="mb-6 flex items-center justify-center gap-2.5 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink">
              <img src="/favicon.svg" alt="" className="h-6 w-6" />
            </span>
            <div>
              <p className="font-serif text-lg leading-none">Chronos-V</p>
              <p className="mt-1 text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
                Life, intelligently timed
              </p>
            </div>
          </div>

          {/* Recovery has one job — set a new password. The sign-in/create
              toggle and welcome heading only competed with that form. */}
          {!recoveryMode ? (
            <>
              <div
                className="grid grid-cols-2 rounded-xl bg-secondary/60 p-1"
                aria-label="Account action"
              >
                <button
                  type="button"
                  aria-pressed={mode === "signin"}
                  onClick={() => {
                    setMode("signin");
                    setAuthError(null);
                    setPendingEmail(null);
                  }}
                  disabled={loading}
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                    mode === "signin"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "signup"}
                  onClick={() => {
                    setMode("signup");
                    setAuthError(null);
                    setPendingEmail(null);
                    setVerificationNotice(null);
                  }}
                  disabled={loading}
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                    mode === "signup"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Create account
                </button>
              </div>

              <div className="mt-7">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
                  {mode === "signin" ? "Welcome back" : "Begin with Chronos-V"}
                </p>
                <h2 className="mt-2 font-serif text-3xl leading-tight text-foreground">
                  {mode === "signin" ? "Your day is waiting." : "Make room for what matters."}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {mode === "signin"
                    ? next
                      ? "Sign in to continue securely."
                      : "Sign in to return to your unified schedule."
                    : "Create your private account and start building a schedule around real life."}
                </p>
              </div>
            </>
          ) : null}

          {verificationNotice ? (
            <div
              role="status"
              className="mt-5 flex gap-3 rounded-2xl border border-leaf/20 bg-leaf/10 px-4 py-3 text-sm text-foreground"
            >
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-leaf" />
              <p>{verificationNotice}</p>
            </div>
          ) : null}

          {recoveryMode ? (
            <form onSubmit={handleSetNewPassword} className="mt-7 space-y-4">
              <div>
                <h3 className="font-serif text-2xl text-foreground">Set a new password</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  You followed a password reset link. Choose a new password to finish.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-password">New password</Label>
                <div className="relative">
                  <Input
                    id="new-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-11 bg-background pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">Use at least six characters.</p>
              </div>
              {authError ? (
                <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {authError}
                </p>
              ) : null}
              <Button type="submit" disabled={loading} className="h-11 w-full">
                <span aria-live="polite">{loading ? "Please wait…" : "Update password"}</span>
              </Button>
            </form>
          ) : pendingEmail ? (
            <div className="mt-7 space-y-5 text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/10 text-accent">
                <Mail className="h-6 w-6" />
              </span>
              <div>
                <h3 className="font-serif text-2xl text-foreground">Check your inbox</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  We sent a verification link to{" "}
                  <span className="font-medium text-foreground">{pendingEmail}</span>. Open it in
                  this browser to finish creating your account.
                </p>
              </div>

              {authError ? (
                <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {authError}
                </p>
              ) : null}

              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={handleResendVerification}
                className="h-11 w-full bg-background"
              >
                {loading ? "Sending…" : "Resend verification email"}
              </Button>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setPendingEmail(null);
                  setAuthError(null);
                }}
                className="text-sm font-medium text-accent hover:underline disabled:opacity-50"
              >
                Use a different email
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-7 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11 bg-background"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-11 bg-background pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {mode === "signup" ? (
                  <p className="text-xs text-muted-foreground">Use at least six characters.</p>
                ) : null}
              </div>

              {authError ? (
                <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {authError}
                </p>
              ) : null}

              <Button type="submit" disabled={loading} className="h-11 w-full">
                <span aria-live="polite">
                  {loading ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
                </span>
              </Button>
              {/* Visible in both modes: the signup "account already exists"
                  message points here, and Google-account users in the app
                  need it to set a password without hunting for the toggle. */}
              <button
                type="button"
                disabled={loading}
                onClick={handleForgotPassword}
                className="w-full text-center text-sm font-medium text-accent hover:underline disabled:opacity-50"
              >
                Forgot password?
              </button>
            </form>
          )}

          {!pendingEmail && !recoveryMode ? (
            <>
              <div className="relative my-6 text-center text-xs text-muted-foreground">
                <span className="relative z-10 bg-card px-3">or continue with</span>
                <span className="absolute left-0 right-0 top-1/2 h-px bg-border" />
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={handleGoogle}
                disabled={loading || (isNativeApp && !nativeGoogleAvailable)}
                className="h-11 w-full bg-background"
              >
                <span className="mr-2 flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-[10px] font-semibold text-background">
                  G
                </span>
                {loading ? "Connecting…" : "Continue with Google"}
              </Button>
              {/* The broker signs in the phone's browser, not the app, so the
                  Android app offers Microsoft sign-in on the website only. */}
              {!isNativeApp ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleMicrosoft}
                  disabled={loading}
                  className="mt-3 h-11 w-full bg-background"
                >
                  <svg viewBox="0 0 21 21" aria-hidden="true" className="mr-2 h-5 w-5">
                    <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                    <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                    <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
                    <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
                  </svg>
                  {loading ? "Connecting…" : "Continue with Microsoft"}
                </Button>
              ) : null}
              {isNativeApp && !nativeGoogleAvailable ? (
                <p role="status" className="mt-3 text-center text-sm text-muted-foreground">
                  Google sign-in is not available in the Android app yet. Use email sign-in
                  above — if you normally use Google, choose Forgot password to set a password
                  for that email first.
                </p>
              ) : null}
            </>
          ) : null}

          <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
            By continuing, you create a private session on this device. Connected calendars and
            inboxes are always optional.
          </p>
        </div>
        <footer className="mx-auto mt-6 w-full max-w-md text-center text-xs text-muted-foreground">
          <nav className="flex items-center justify-center gap-4">
            <Link to="/privacy-policy" className="underline underline-offset-2 hover:text-foreground">
              Privacy policy
            </Link>
            <Link to="/terms" className="underline underline-offset-2 hover:text-foreground">
              Terms of service
            </Link>
          </nav>
          <p className="mt-2">© 2026 Verolane Digital Solutions Limited</p>
        </footer>
      </section>
    </main>
  );
}
