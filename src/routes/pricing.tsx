import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  FREE_FEATURE_LIST,
  PLUS_FEATURE_LIST,
  PLUS_PRICES,
  PLUS_TAX_NOTE,
  type BillingInterval,
  type BillingState,
} from "@/lib/billing";
import {
  createBillingPortalSession,
  createPlusCheckoutSession,
  getBillingAvailability,
  getMyBillingState,
} from "@/lib/billing.functions";

export const Route = createFileRoute("/pricing")({
  // SSR: plan content must render for crawlers / no-JS; auth + checkout
  // availability enhance on the client (window only touched in handlers).
  validateSearch: (s: Record<string, unknown>): { checkout?: string; plan?: BillingInterval } => {
    const checkout = s["checkout"];
    const plan = s["plan"];
    return {
      ...(typeof checkout === "string" ? { checkout } : {}),
      ...(plan === "month" || plan === "year" ? { plan } : {}),
    };
  },
  component: PricingPage,
  head: () => ({
    meta: [
      { title: "Pricing · Chronos-V" },
      {
        name: "description",
        content:
          "Chronos-V pricing in Canadian dollars: Free for everyday planning with one connected calendar, or Plus at CA$9.99/month or CA$79/year for booking links, forecasting, Smart Inbox, household sharing and unlimited calendars.",
      },
      { property: "og:title", content: "Pricing · Chronos-V" },
      {
        property: "og:description",
        content:
          "Free for everyday planning. Plus is CA$9.99/month or CA$79/year for booking links, forecasting, Smart Inbox and unlimited calendars.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://verolane.online/pricing" },
      { property: "og:image", content: "https://verolane.online/og-image.png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "Chronos-V — your schedule, synthesized" },
      { property: "og:site_name", content: "Chronos-V" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Pricing · Chronos-V" },
      {
        name: "twitter:description",
        content:
          "Free for everyday planning. Plus is CA$9.99/month or CA$79/year for booking links, forecasting, Smart Inbox and unlimited calendars.",
      },
      { name: "twitter:image:alt", content: "Chronos-V — your schedule, synthesized" },
      { name: "twitter:image", content: "https://verolane.online/og-image.png" },
    ],
    links: [{ rel: "canonical", href: "https://verolane.online/pricing" }],
  }),
});

function FeatureList({ items }: { items: readonly string[] }) {
  return (
    <ul className="mt-5 space-y-2.5 text-[15px] text-muted-foreground">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2.5">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function PricingPage() {
  const { checkout, plan } = Route.useSearch();
  const resumed = useRef(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [state, setState] = useState<BillingState | null>(null);
  const [busy, setBusy] = useState<BillingInterval | "portal" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [availabilityError, setAvailabilityError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setAvailabilityError(false);
    getBillingAvailability()
      .then((result) => active && setConfigured(result.checkoutConfigured))
      .catch(() => {
        // Distinct from "checkout not configured yet": offer a retry.
        if (active) setAvailabilityError(true);
      });
    supabase.auth
      .getUser()
      .then(async ({ data }) => {
        if (!active) return;
        setSignedIn(Boolean(data.user));
        if (data.user) {
          try {
            const billing = await getMyBillingState();
            if (active) setState(billing);
          } catch {
            // Plan display is best-effort; checkout errors surface on click.
          }
        }
      })
      .catch(() => active && setSignedIn(false));
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  async function startCheckout(interval: BillingInterval) {
    setError(null);
    // Still checking who is signed in: do nothing rather than guess.
    if (signedIn === null) return;
    if (!signedIn) {
      // Sign in first, then come straight back and open this checkout.
      window.location.href = `/auth?next=${encodeURIComponent(`/pricing?plan=${interval}`)}`;
      return;
    }
    setBusy(interval);
    try {
      const { url } = await createPlusCheckoutSession({ data: { interval } });
      window.location.href = url;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Checkout couldn't open. Please try again, or email jeff@verolane.ca.",
      );
      setBusy(null);
    }
  }

  async function openPortal() {
    setError(null);
    setBusy("portal");
    try {
      const { url } = await createBillingPortalSession();
      window.location.href = url;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Billing management couldn't open. Email jeff@verolane.ca and we'll help.",
      );
      setBusy(null);
    }
  }

  const isPlus = state?.plan === "plus";

  // Back from sign-in with a plan chosen: open that checkout once. Only
  // after the server has said this account is not already on Plus.
  useEffect(() => {
    if (!plan || resumed.current) return;
    if (signedIn !== true || configured !== true || !state || state.plan === "plus") return;
    resumed.current = true;
    void startCheckout(plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, signedIn, configured, state]);

  return (
    <main id="main-content" tabIndex={-1} className="verolane-wash relative min-h-screen bg-background outline-none">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      <div className="relative mx-auto max-w-[900px] px-4 py-10 sm:px-6 lg:py-14">
        <Link to="/" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink">
            <img src="/favicon.svg" alt="" className="h-6 w-6" />
          </span>
          Chronos-V
        </Link>

        <h1 className="mt-6 font-serif text-3xl text-foreground sm:text-4xl">
          Simple pricing, in Canadian dollars
        </h1>
        <p className="mt-3 max-w-[640px] text-[15px] leading-relaxed text-muted-foreground">
          Start free. Upgrade to Plus when Chronos-V is planning your whole life, not
          just one calendar. Exporting your data, deleting your account, and
          disconnecting a calendar are free on every plan — always.
        </p>

        {checkout === "success" ? (
          <p
            role="status"
            className="mt-6 rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground"
          >
            Thank you — your Plus subscription is being confirmed. It usually appears
            within a minute; refresh this page if it doesn't.
          </p>
        ) : null}
        {checkout === "cancelled" ? (
          <p
            role="status"
            className="mt-6 rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground"
          >
            Checkout cancelled — nothing was charged. You're still on the free plan.
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="mt-6 rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-8 grid gap-5 md:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-6">
            <h2 className="font-serif text-xl text-foreground">Free</h2>
            <p className="mt-2 text-3xl font-semibold text-foreground">
              CA$0
              <span className="text-sm font-normal text-muted-foreground"> / forever</span>
            </p>
            <FeatureList items={FREE_FEATURE_LIST} />
            <Link
              to="/auth"
              className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-xl border border-border bg-background text-sm font-medium text-foreground"
            >
              {signedIn ? "You're signed in" : "Start free"}
            </Link>
          </section>

          <section className="rounded-2xl border border-foreground/30 bg-card p-6">
            <h2 className="font-serif text-xl text-foreground">Chronos-V Plus</h2>
            <p className="mt-2 text-3xl font-semibold text-foreground">
              {PLUS_PRICES.month.label}
              <span className="text-sm font-normal text-muted-foreground"> / month</span>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              or {PLUS_PRICES.year.label} / year (about two months free)
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Billed in CAD, plus applicable tax.</p>
            <FeatureList items={PLUS_FEATURE_LIST} />

            {availabilityError ? (
              <div role="alert" className="mt-6 rounded-xl border border-border bg-background px-4 py-3 text-sm text-muted-foreground">
                <p>We couldn't check checkout availability just now.</p>
                <button
                  type="button"
                  onClick={() => setLoadAttempt((n) => n + 1)}
                  className="mt-2 inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground"
                >
                  Try again
                </button>
              </div>
            ) : configured === null && !isPlus ? (
              <p role="status" className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                Checking checkout availability…
              </p>
            ) : isPlus && state?.complimentary ? (
              <div
                role="status"
                className="mt-6 rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground"
              >
                <p className="font-medium">Plus is active on your account — free.</p>
                <p className="mt-1 text-muted-foreground">
                  This is a complimentary plan: there is no subscription, no card on file,
                  and nothing will be charged.
                </p>
              </div>
            ) : isPlus ? (
              <div className="mt-6">
                <p role="status" className="text-sm font-medium text-foreground">
                  You're on Plus
                  {state?.interval ? ` (${state.interval === "year" ? "yearly" : "monthly"})` : ""}
                  {state?.cancelAtPeriodEnd && state.currentPeriodEnd
                    ? ` — cancelling on ${new Date(state.currentPeriodEnd).toLocaleDateString()}`
                    : ""}
                  .
                </p>
                <button
                  type="button"
                  onClick={openPortal}
                  disabled={busy !== null}
                  className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-xl bg-ink text-sm font-medium text-paper disabled:opacity-60"
                >
                  {busy === "portal" ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    "Manage or cancel billing"
                  )}
                </button>
              </div>
            ) : configured === false ? (
              <p
                role="status"
                className="mt-6 rounded-xl border border-border bg-background px-4 py-3 text-sm text-muted-foreground"
              >
                Plus checkout opens soon — we're finishing payment setup. Everything
                free today stays free. Questions:{" "}
                <a
                  href="mailto:jeff@verolane.ca"
                  className="font-medium text-foreground underline underline-offset-2"
                >
                  jeff@verolane.ca
                </a>
                .
              </p>
            ) : (
              <div className="mt-6 grid gap-2.5">
                {(["month", "year"] as const).map((interval) => (
                  <button
                    key={interval}
                    type="button"
                    onClick={() => startCheckout(interval)}
                    disabled={busy !== null || configured === null || signedIn === null}
                    className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-ink text-sm font-medium text-paper disabled:opacity-60"
                  >
                    {busy === interval ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      `Get Plus — ${PLUS_PRICES[interval].label}/${PLUS_PRICES[interval].per}`
                    )}
                  </button>
                ))}
                <p className="text-center text-xs text-muted-foreground">
                  Secure checkout by Stripe. Cancel anytime; Plus stays active until
                  the end of the period you paid for.
                </p>
              </div>
            )}
          </section>
        </div>

        <div className="mt-10 space-y-3 text-[15px] leading-relaxed text-muted-foreground">
          <h2 className="font-serif text-xl text-foreground">Plain-language billing</h2>
          <p>
            Plus renews automatically at the price above until you cancel. Cancel in
            one click from "Manage or cancel billing" on this page, or email{" "}
            <a
              href="mailto:jeff@verolane.ca"
              className="font-medium text-foreground underline underline-offset-2"
            >
              jeff@verolane.ca
            </a>{" "}
            and we'll cancel it for you. {PLUS_TAX_NOTE}
          </p>
          <p>
            We never see or store your card number — Stripe handles payment. If a
            payment fails, Plus stays on during Stripe's retry window and only turns
            off if the subscription is finally cancelled; your data is never deleted
            for a billing problem.
          </p>
          <p>
            See our{" "}
            <Link to="/terms" className="font-medium text-foreground underline underline-offset-2">
              Terms of service
            </Link>
            ,{" "}
            <Link
              to="/privacy-policy"
              className="font-medium text-foreground underline underline-offset-2"
            >
              Privacy policy
            </Link>
            , and{" "}
            <Link to="/support" className="font-medium text-foreground underline underline-offset-2">
              Support
            </Link>{" "}
            pages.
          </p>
        </div>
      </div>
    </main>
  );
}
