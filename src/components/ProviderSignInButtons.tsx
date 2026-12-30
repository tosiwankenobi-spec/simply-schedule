import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { lovable } from "@/integrations/lovable/index";
import { googleReturnUrl } from "@/lib/google-auth-return";

function GoogleMark() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" className="h-[18px] w-[18px] shrink-0">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg viewBox="0 0 21 21" aria-hidden="true" className="h-[18px] w-[18px] shrink-0">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

type Provider = "google" | "microsoft";
const NAME: Record<Provider, string> = { google: "Google", microsoft: "Microsoft" };

/**
 * "Continue with Google / Microsoft" for the public landing page. Same
 * sign-in call, return page and destination handling as the sign-in page:
 * the provider returns to /auth/google-return, which sends the person on
 * to their schedule.
 */
export function ProviderSignInButtons({ className = "" }: { className?: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start(provider: Provider) {
    setBusy(provider);
    setError(null);
    try {
      sessionStorage.removeItem("chronos-google-next");
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: googleReturnUrl(window.location.origin, false),
      });
      if (result.error) {
        setError(`${NAME[provider]} sign-in failed. Please try again, or sign in with email.`);
        toast.error(`${NAME[provider]} sign-in failed`);
        return;
      }
      if (result.redirected) return;
      await navigate({ to: "/app", replace: true });
    } catch {
      setError(`${NAME[provider]} sign-in failed. Please try again, or sign in with email.`);
      toast.error(`${NAME[provider]} sign-in failed`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={className}>
      <div className="flex flex-col gap-3 sm:flex-row">
        {(["google", "microsoft"] as const).map((provider) => (
          <button
            key={provider}
            type="button"
            onClick={() => void start(provider)}
            disabled={busy !== null}
            className="provider-button inline-flex min-h-11 flex-1 items-center justify-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors"
          >
            {provider === "google" ? <GoogleMark /> : <MicrosoftMark />}
            <span aria-live="polite">
              {busy === provider ? "Connecting…" : `Continue with ${NAME[provider]}`}
            </span>
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-3 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
