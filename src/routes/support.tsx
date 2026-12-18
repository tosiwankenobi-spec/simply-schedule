import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/support")({
  component: SupportPage,
  head: () => ({
    meta: [
      { title: "Support · Chronos-V" },
      {
        name: "description",
        content:
          "Get help with Chronos-V: sign-in, calendar and email connections, exporting or deleting your data, and Plus billing. Contact jeff@verolane.ca.",
      },
      { property: "og:title", content: "Support · Chronos-V" },
      {
        property: "og:description",
        content: "Help with sign-in, connections, your data, and billing.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://verolane.online/support" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: "https://verolane.online/support" }],
  }),
});

const linkClass = "font-medium text-foreground underline underline-offset-2";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="font-serif text-xl text-foreground">{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-muted-foreground">
        {children}
      </div>
    </section>
  );
}

function SupportEmail() {
  return (
    <a href="mailto:jeff@verolane.ca" className={linkClass}>
      jeff@verolane.ca
    </a>
  );
}

function SupportPage() {
  return (
    <main id="main-content" tabIndex={-1} className="verolane-wash relative min-h-screen bg-background outline-none">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      <div className="relative mx-auto max-w-[760px] px-4 py-10 sm:px-6 lg:py-14">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink">
            <img src="/favicon.svg" alt="" className="h-6 w-6" />
          </span>
          Chronos-V
        </Link>

        <h1 className="mt-6 font-serif text-3xl text-foreground sm:text-4xl">Support</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
          Chronos-V is made by Verolane Digital Solutions Limited in Regina,
          Saskatchewan, Canada. A real person reads every message: email{" "}
          <SupportEmail /> and tell us what happened, what device you're on, and the
          email on your account. We aim to reply within two business days.
        </p>

        <Section title="Signing in">
          <p>
            On the web you can sign in with email and password or with Google. In the
            Android app, sign in with email for now — if you normally use Google,
            choose <span className="font-medium text-foreground">Forgot password</span>{" "}
            on the sign-in screen to set a password for that same email address, then
            sign in with it in the app. Native Google sign-in for Android is in
            preparation.
          </p>
          <p>
            Not getting a password-reset or verification email? Check spam/promotions,
            wait a few minutes, then try once more. Still nothing — email{" "}
            <SupportEmail /> from the address on the account.
          </p>
        </Section>

        <Section title="Calendar and email connections">
          <p>
            Connections are always optional and only happen with your approval. You can
            pause a connection, delete the copies Chronos-V imported, or disconnect
            Google/Microsoft entirely at any time in your privacy and connection
            settings. Disconnecting never changes the originals in your Google or
            Microsoft account, and it is free on every plan.
          </p>
          <p>
            If a connection stops syncing, open the Sync centre in the app — it shows
            each connection's state, last successful sync, and the exact fix (usually
            reconnecting). If it still fails, send us a screenshot of that screen.
          </p>
        </Section>

        <Section title="Your data: export and delete">
          <p>
            You can export your plan as an iCalendar (.ics) file from inside the app,
            and permanently delete your account and everything stored with it under{" "}
            <Link to="/settings" className={linkClass}>
              Settings → Delete account
            </Link>
            . Both are free, on every plan, with no retention tricks. Deletion is
            immediate and cannot be undone, so export first if you want a copy.
          </p>
          <p>
            Can't sign in but want your data exported or deleted? Email{" "}
            <SupportEmail /> from the address on the account and we'll process it for
            you. Details are in our{" "}
            <Link to="/privacy-policy" className={linkClass}>
              Privacy policy
            </Link>
            .
          </p>
        </Section>

        <Section title="Chronos-V Plus billing">
          <p>
            Plus is CA$9.99/month or CA$79/year; see the{" "}
            <Link to="/pricing" className={linkClass}>
              Pricing page
            </Link>{" "}
            for what's included. Payment is handled by Stripe — we never see your card
            number. Cancel anytime from "Manage or cancel billing" on the pricing page
            (sign in first), or email <SupportEmail /> and we'll cancel it for you.
            Plus stays active until the end of the period you already paid for, and
            your data is never deleted over a billing problem.
          </p>
          <p>
            Charged by mistake, or subscribed twice? Email <SupportEmail /> with the
            date and amount and we'll sort it out.
          </p>
        </Section>

        <Section title="Something looks wrong">
          <p>
            AI suggestions always wait for your approval — nothing is added to your plan
            or sent to your calendar without your OK. If a suggestion, sync, or reminder
            misbehaves, tell us the date/time it happened and what you expected; that
            makes it much faster to find and fix.
          </p>
          <p>
            Security concern? Email <SupportEmail /> right away with "security" in the
            subject.
          </p>
        </Section>

        <Section title="More">
          <p>
            <Link to="/pricing" className={linkClass}>
              Pricing
            </Link>{" "}
            ·{" "}
            <Link to="/privacy-policy" className={linkClass}>
              Privacy policy
            </Link>{" "}
            ·{" "}
            <Link to="/terms" className={linkClass}>
              Terms of service
            </Link>
          </p>
        </Section>
      </div>
    </main>
  );
}
