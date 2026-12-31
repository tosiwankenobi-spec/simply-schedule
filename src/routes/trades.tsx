import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Minus } from "lucide-react";
import { DEFAULT_SERVICE_TEMPLATES, formatDuration } from "@/lib/trades";

const TITLE = "Chronos-V for Trades · Online booking for cleaning businesses";
const DESCRIPTION =
  "Online booking for cleaning businesses: customers pick a service and a free time, and get email reminders. Planned at CA$19.99/month — coming soon, not yet available to buy.";

export const Route = createFileRoute("/trades")({
  component: TradesPage,
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://verolane.online/trades" },
      { property: "og:image", content: "https://verolane.online/og-image.png" },
      { property: "og:site_name", content: "Chronos-V" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
    ],
    links: [{ rel: "canonical", href: "https://verolane.online/trades" }],
  }),
});

const INCLUDED = [
  "A “Book a service call” page with your business name, logo, phone number and a short intro",
  "Your own list of services, each with its own length — customers only see times that fit",
  "A travel buffer of 0 to 60 minutes kept free around the jobs already in your schedule",
  "Your service area and the communities you serve, shown to customers as text",
  "Email to the customer: a confirmation when they book, a reminder the day before and one the morning of — each can be switched off",
  "Your no-show and reschedule policy on the booking page and in the confirmation email",
];

const NOT_INCLUDED = [
  "Text-message (SMS) reminders — reminders are by email only",
  "Deposits or payments for jobs",
  "Dispatch, crew assignment or route planning",
  "Address checking against your service area — it is shown as text only",
];

const INTEREST_MAIL =
  "mailto:jeff@verolane.ca?subject=Chronos-V%20for%20Trades%20%E2%80%94%20tell%20me%20when%20it%20opens";

function TradesPage() {
  return (
    <main id="main-content" tabIndex={-1} className="verolane-wash relative min-h-screen bg-background outline-none">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      <div className="relative mx-auto max-w-[920px] px-4 py-8 sm:px-6 sm:py-12">
        <nav aria-label="Main" className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-sm">
          <Link to="/" className="inline-flex min-h-11 items-center font-serif text-lg text-foreground">
            Chronos-V
          </Link>
          <span className="flex flex-wrap gap-x-5">
            <Link to="/pricing" className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Pricing
            </Link>
            <Link to="/auth" search={{ next: undefined }} className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Sign in
            </Link>
          </span>
        </nav>

        <header className="mt-8">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
            Chronos-V for Trades · Cleaners first
          </p>
          <h1 className="mt-3 font-serif text-4xl leading-tight text-foreground sm:text-5xl">
            Online booking for cleaning businesses
          </h1>
          <p className="mt-4 max-w-[640px] text-[17px] leading-8 text-muted-foreground">
            Give customers one link. They choose the clean they want, pick a time that is actually
            free in your schedule, and get reminded by email. The job lands in your Chronos-V
            schedule.
          </p>
        </header>

        <section aria-labelledby="trades-services" className="mt-10">
          <h2 id="trades-services" className="font-serif text-2xl text-foreground">
            Starts with four cleaning services
          </h2>
          <p className="mt-2 text-[15px] leading-7 text-muted-foreground">
            Rename them, change the length, hide one or add your own.
          </p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {DEFAULT_SERVICE_TEMPLATES.map((service) => (
              <li key={service.id} className="rounded-2xl border border-border bg-card/90 px-4 py-3">
                <span className="block text-sm font-semibold text-foreground">{service.name}</span>
                <span className="text-sm text-muted-foreground">{formatDuration(service.durationMin)}</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <section aria-labelledby="trades-included" className="rounded-2xl border border-border bg-card/90 p-5 sm:p-6">
            <h2 id="trades-included" className="font-serif text-2xl text-foreground">
              What it does
            </h2>
            <ul className="mt-4 space-y-3 text-[15px] leading-7 text-muted-foreground">
              {INCLUDED.map((item) => (
                <li key={item} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
                  <Check className="mt-1.5 h-4 w-4 text-accent" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="trades-not-included" className="rounded-2xl border border-border bg-card/60 p-5 sm:p-6">
            <h2 id="trades-not-included" className="font-serif text-2xl text-foreground">
              What it does not do
            </h2>
            <ul className="mt-4 space-y-3 text-[15px] leading-7 text-muted-foreground">
              {NOT_INCLUDED.map((item) => (
                <li key={item} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
                  <Minus className="mt-1.5 h-4 w-4" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section aria-labelledby="trades-pricing" className="mt-10 rounded-2xl bg-ink p-6 text-paper sm:p-8">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-leaf">Planned pricing</p>
          <h2 id="trades-pricing" className="mt-2 font-serif text-3xl">
            Chronos-V for Trades — CA$19.99/mo
          </h2>
          <p className="mt-2 text-[15px] leading-7 text-paper/75" data-testid="trades-availability">
            Coming soon — not yet available to buy. There is nothing to pay for here today.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a
              href={INTEREST_MAIL}
              className="inline-flex min-h-11 items-center rounded-full bg-paper px-5 text-sm font-medium text-ink hover:bg-paper/90"
            >
              Email me when it opens
            </a>
            <Link
              to="/auth"
              search={{ next: undefined }}
              className="inline-flex min-h-11 items-center rounded-full border border-paper/40 px-5 text-sm font-medium text-paper hover:bg-paper/10"
            >
              Create a free Chronos-V account
            </Link>
          </div>
          <p className="mt-4 text-xs leading-6 text-paper/60">
            “Email me when it opens” starts an email to jeff@verolane.ca. A free account gives you
            the everyday planner; it does not include Trades.
          </p>
        </section>

        <footer className="mt-10 flex flex-col gap-3 border-t border-border pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 Verolane Digital Solutions Limited</p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-1">
            <Link to="/privacy-policy" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-foreground">
              Privacy policy
            </Link>
            <Link to="/terms" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-foreground">
              Terms of service
            </Link>
            <Link to="/support" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-foreground">
              Support
            </Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
