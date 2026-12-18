import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { LoaderCircle } from "lucide-react";

export const Route = createFileRoute("/")({
  component: IndexRedirect,
  head: () => ({
    meta: [
      { title: "Chronos-V — Your schedule, synthesized" },
      {
        name: "description",
        content:
          "Chronos-V turns your email, calendar, and notes into one planned day, with smart scheduling and reminders.",
      },
      { property: "og:title", content: "Chronos-V — Your schedule, synthesized" },
      {
        property: "og:description",
        content:
          "Chronos-V turns your email, calendar, and notes into one planned day, with smart scheduling and reminders.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://verolane.online/" },
      { property: "og:image", content: "https://verolane.online/og-image.svg" },
      { property: "og:image:alt", content: "Chronos-V — your schedule, synthesized" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Chronos-V — Your schedule, synthesized" },
      { name: "twitter:image", content: "https://verolane.online/og-image.svg" },
    ],
    links: [{ rel: "canonical", href: "https://verolane.online/" }],
  }),
});

function IndexRedirect() {
  const navigate = useNavigate();
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    let active = true;
    // Never strand visitors on a spinner: if the auth check errors or
    // takes too long (cold start, offline), offer explicit CTAs instead.
    const timeout = setTimeout(() => active && setStalled(true), 4000);
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (active) navigate({ to: data.user ? "/app" : "/auth", replace: true });
      })
      .catch(() => active && setStalled(true))
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [navigate]);
  return (
    <main id="main-content" tabIndex={-1} className="verolane-wash relative flex min-h-screen outline-none items-center justify-center bg-background px-4">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      <div className="relative text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-ink shadow-[0_20px_50px_rgba(0,46,40,0.16)]">
          <img src="/favicon.svg" alt="" className="h-9 w-9" />
        </span>
        <h1 className="mt-4 font-serif text-xl text-foreground">
          Chronos-V — your schedule, synthesized
        </h1>
        {stalled ? (
          <div role="status" className="mt-4">
            <p className="text-sm text-muted-foreground">
              This is taking longer than usual. Jump straight in:
            </p>
            <div className="mt-4 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                to="/auth"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-ink px-5 text-sm font-semibold text-paper"
              >
                Sign in or start free
              </Link>
              <Link
                to="/pricing"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-5 text-sm font-semibold text-foreground"
              >
                See pricing
              </Link>
            </div>
          </div>
        ) : (
          <div
            role="status"
            className="mt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground"
          >
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden />
            <span>Opening your schedule…</span>
          </div>
        )}
      </div>
      <footer className="absolute inset-x-0 bottom-6 text-center text-xs text-muted-foreground">
        <nav className="flex items-center justify-center gap-4">
          <Link to="/privacy-policy" className="inline-flex min-h-11 items-center px-1 underline underline-offset-2 hover:text-foreground">
            Privacy policy
          </Link>
          <Link to="/terms" className="inline-flex min-h-11 items-center px-1 underline underline-offset-2 hover:text-foreground">
            Terms of service
          </Link>
          <Link to="/pricing" className="inline-flex min-h-11 items-center px-1 underline underline-offset-2 hover:text-foreground">
            Pricing
          </Link>
          <Link to="/support" className="inline-flex min-h-11 items-center px-1 underline underline-offset-2 hover:text-foreground">
            Support
          </Link>
        </nav>
        <p className="mt-2">© 2026 Verolane Digital Solutions Limited</p>
      </footer>
    </main>
  );
}
