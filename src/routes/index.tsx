import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  BellRing,
  CalendarClock,
  CalendarRange,
  Check,
  Crosshair,
  LoaderCircle,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ProviderSignInButtons } from "@/components/ProviderSignInButtons";
import { AI_DAILY_CAPS, PLUS_PRICES } from "@/lib/billing";

export const Route = createFileRoute("/")({
  component: LandingPage,
  head: () => ({
    meta: [
      { title: "Chronos-V — Your schedule, synthesized" },
      {
        name: "description",
        content:
          "Chronos-V is a day planner that spots scheduling conflicts and fixes them in one tap, with focus sessions, reminders and Outlook calendar sync. Free to start; Plus is CA$9.99 a month or CA$79 a year.",
      },
      { property: "og:title", content: "Chronos-V — Your schedule, synthesized" },
      {
        property: "og:description",
        content:
          "Chronos-V is a day planner that spots scheduling conflicts and fixes them in one tap, with focus sessions, reminders and Outlook calendar sync. Free to start; Plus is CA$9.99 a month or CA$79 a year.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://verolane.online/" },
      { property: "og:image", content: "https://verolane.online/og-image.png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "Chronos-V — your schedule, synthesized" },
      { property: "og:site_name", content: "Chronos-V" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Chronos-V — Your schedule, synthesized" },
      { name: "twitter:description", content: "Chronos-V is a day planner that spots scheduling conflicts and fixes them in one tap, with focus sessions, reminders and Outlook calendar sync. Free to start; Plus is CA$9.99 a month or CA$79 a year." },
      { name: "twitter:image", content: "https://verolane.online/og-image.png" },
      { name: "twitter:image:alt", content: "Chronos-V — your schedule, synthesized" },
    ],
    links: [{ rel: "canonical", href: "https://verolane.online/" }],
  }),
});

const FEATURES = [
  {
    icon: Sparkles,
    title: "Smart scheduling",
    body: "Chronos-V lists every overlap in the next 7 days (14 on Plus) and suggests the next free times inside your working hours. One tap moves the event, and Undo puts it back.",
  },
  {
    icon: CalendarClock,
    title: "Private booking links (Plus)",
    body: "Share a link and people pick a free time, shown in their own time zone. They see only free slots, never your event titles. Guests get a confirmation email and reminders before the meeting.",
  },
  {
    icon: Crosshair,
    title: "Focus",
    body: "One task at a time. Focus picks the next task that fits the gap before your next commitment and runs a focus-and-break rhythm.",
  },
  {
    icon: BellRing,
    title: "Push notifications",
    body: "Reminders arrive on your devices even when Chronos-V is closed. Mark a task done or snooze it straight from the notification.",
  },
  {
    icon: CalendarRange,
    title: "Connected calendars",
    body: "Connect your Microsoft Outlook calendar for two-way sync, or import a calendar file. Free includes one connected calendar; Plus has no limit. A status indicator shows when each calendar last synced.",
  },
] as const;

const INCLUDED = [
  "Daily plan, capture and task list",
  "Smart scheduling: conflicts checked 7 days ahead",
  "Focus sessions",
  "Push notifications and reminders",
  "One connected calendar, plus calendar file import",
  "Export, delete and disconnect — always free",
] as const;

const PLUS_INCLUDED = [
  "Everything in Free",
  "Private booking links with guest confirmation and reminders",
  "Unlimited connected calendars",
  "Smart scheduling: conflicts checked 14 days ahead",
  "Deadline and capacity forecasting",
  "Smart Inbox: appointment suggestions from your Outlook email",
  "Replanning that learns from your decisions",
  "Household sharing",
] as const;

function LandingPage() {
  const navigate = useNavigate();
  // Signed-in visitors go straight to their schedule. Everyone else — and
  // search engines — get this page. The check never hides the page.
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        if (data.session) {
          setOpening(true);
          void navigate({ to: "/app", replace: true });
        } else if (Capacitor.isNativePlatform()) {
          // The installed app opens on its own sign-in screen.
          void navigate({ to: "/auth", search: { next: undefined }, replace: true });
        }
      })
      .catch(() => {
        /* stay on the public page */
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <div className="verolane-wash relative min-h-screen bg-background">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      {opening ? (
        <p
          role="status"
          className="fixed inset-x-0 top-0 z-20 flex items-center justify-center gap-2 bg-ink py-2 text-xs text-paper"
        >
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden /> Opening your schedule…
        </p>
      ) : null}

      <header className="relative mx-auto flex max-w-[1120px] items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Link to="/" className="flex min-h-11 items-center gap-2.5">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-ink">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
          </span>
          <span className="font-serif text-xl text-foreground">Chronos-V</span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1 text-sm">
          <Link
            to="/pricing"
            className="inline-flex min-h-11 items-center rounded-xl px-3 text-muted-foreground hover:text-foreground"
          >
            Pricing
          </Link>
          <Link
            to="/auth"
            search={{ next: undefined }}
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 font-medium text-foreground"
          >
            Sign in
          </Link>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1} className="relative outline-none">
        <section className="mx-auto grid max-w-[1120px] gap-10 px-4 pb-14 pt-6 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:pt-12">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-accent">
              Your schedule, synthesized
            </p>
            <h1 className="mt-3 font-serif text-4xl leading-[1.08] text-foreground sm:text-5xl lg:text-6xl">
              A day planner that <span className="italic text-accent">fixes clashes</span> for you.
            </h1>
            <p className="mt-5 max-w-[560px] text-base leading-7 text-muted-foreground sm:text-lg">
              Chronos-V brings your calendar and tasks into one plan, shows where events overlap,
              and offers the next free time in one tap. Share a booking link, focus on one thing,
              and get reminders on your devices.
            </p>

            <div className="mt-7 max-w-[520px]">
              <ProviderSignInButtons />
              <p className="mt-3 text-sm text-muted-foreground">
                Prefer email?{" "}
                <Link
                  to="/auth"
                  search={{ next: undefined }}
                  className="font-medium text-foreground underline underline-offset-2"
                >
                  Sign in or create an account with email
                </Link>
                . Free to start, no card needed.
              </p>
            </div>
          </div>

          <ExampleConflict />
        </section>

        <section aria-labelledby="features-title" className="mx-auto max-w-[1120px] px-4 py-12 sm:px-6">
          <h2 id="features-title" className="font-serif text-3xl text-foreground sm:text-4xl">
            What Chronos-V does
          </h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="rounded-2xl border border-border bg-card/90 p-6">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-secondary text-ink">
                  <feature.icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="mt-4 font-serif text-xl text-foreground">{feature.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{feature.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="pricing-title" className="mx-auto max-w-[1120px] px-4 py-12 sm:px-6">
          <h2 id="pricing-title" className="font-serif text-3xl text-foreground sm:text-4xl">
            Pricing, in Canadian dollars
          </h2>
          <p className="mt-3 max-w-[640px] text-[15px] leading-7 text-muted-foreground">
            The free plan covers everyday planning. Plus adds booking links, forecasting, Smart
            Inbox, household sharing, more calendars and a higher daily limit on AI actions.
          </p>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-6">
              <h3 className="font-serif text-xl text-foreground">Free</h3>
              <p className="mt-2 text-3xl font-semibold text-foreground">
                CA$0<span className="text-sm font-normal text-muted-foreground"> / forever</span>
              </p>
              <ul className="mt-5 space-y-2.5 text-sm text-foreground">
                {INCLUDED.map((item) => (
                  <li key={item} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 text-accent" aria-hidden /> {item}
                  </li>
                ))}
                <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 text-accent" aria-hidden /> Up to{" "}
                  {AI_DAILY_CAPS.free} AI actions a day
                </li>
              </ul>
            </div>
            <div className="rounded-2xl bg-ink p-6 text-paper">
              <h3 className="font-serif text-xl">Chronos-V Plus</h3>
              <p className="mt-2 text-3xl font-semibold">
                {PLUS_PRICES.month.label}
                <span className="text-sm font-normal text-paper/70"> / month</span>
              </p>
              <p className="mt-1 text-sm text-paper/70">or {PLUS_PRICES.year.label} / year</p>
              <ul className="mt-5 space-y-2.5 text-sm">
                {PLUS_INCLUDED.map((item) => (
                  <li key={item} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 text-leaf" aria-hidden /> {item}
                  </li>
                ))}
                <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 text-leaf" aria-hidden /> Up to{" "}
                  {AI_DAILY_CAPS.plus} AI actions a day, instead of {AI_DAILY_CAPS.free}
                </li>
              </ul>
              <Link
                to="/pricing"
                className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-paper px-4 text-sm font-semibold text-ink"
              >
                See Plus pricing
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="start-title" className="mx-auto max-w-[1120px] px-4 pb-16 pt-6 sm:px-6">
          <div className="rounded-3xl border border-border bg-card/90 p-6 sm:p-10">
            <h2 id="start-title" className="font-serif text-3xl text-foreground">
              Start planning today
            </h2>
            <p className="mt-2 max-w-[560px] text-[15px] leading-7 text-muted-foreground">
              Sign in with the account you already use. Connecting a calendar is optional and you
              can disconnect or delete your data at any time.
            </p>
            <ProviderSignInButtons className="mt-6 max-w-[520px]" />
          </div>
        </section>
      </main>

      <footer className="relative border-t border-border">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© 2026 Verolane Digital Solutions Limited</p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-1">
            {(
              [
                ["Sign in", "/auth"],
                ["Pricing", "/pricing"],
                ["For cleaning businesses", "/trades"],
                ["Privacy policy", "/privacy-policy"],
                ["Terms of service", "/terms"],
                ["Support", "/support"],
              ] as const
            ).map(([label, to]) =>
              to === "/auth" ? (
                <Link
                  key={to}
                  to="/auth"
                  search={{ next: undefined }}
                  className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-foreground"
                >
                  {label}
                </Link>
              ) : (
                <Link
                  key={to}
                  to={to}
                  className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-foreground"
                >
                  {label}
                </Link>
              ),
            )}
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** Illustration only — clearly labelled, not anyone's real schedule. */
function ExampleConflict() {
  return (
    <figure
      aria-label="Example of a scheduling conflict and suggested new times"
      className="rounded-3xl bg-ink p-5 text-paper shadow-[0_22px_55px_rgba(0,46,40,0.18)] sm:p-7"
    >
      <figcaption className="flex items-center justify-between gap-3">
        <span className="font-serif text-lg">1 scheduling conflict</span>
        <span className="rounded-full bg-paper/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-paper/70">
          Example
        </span>
      </figcaption>
      <ul className="mt-5 space-y-2 text-sm">
        <li className="rounded-xl bg-paper/10 px-4 py-3">
          <p className="font-medium">Team sync</p>
          <p className="text-paper/65">Thursday · 2:00 – 3:00 PM</p>
        </li>
        <li className="rounded-xl bg-paper/10 px-4 py-3">
          <p className="font-medium">Client call</p>
          <p className="text-paper/65">Thursday · 2:30 – 3:30 PM · overlaps by 30 minutes</p>
        </li>
      </ul>
      <p className="mt-5 text-xs uppercase tracking-[0.16em] text-leaf">Move Client call to</p>
      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        {["Thu 3:30 PM", "Thu 4:30 PM", "Fri 9:00 AM"].map((slot) => (
          <span key={slot} className="rounded-full border border-paper/25 px-3.5 py-1.5">
            {slot}
          </span>
        ))}
      </div>
    </figure>
  );
}
