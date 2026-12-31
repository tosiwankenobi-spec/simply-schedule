import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CalendarCheck2, Clock3, Globe2, MapPin, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TimeZonePicker } from "@/components/TimeZonePicker";
import { bookPublicSlot } from "@/lib/release-a.functions";
import {
  dayKeyInZone,
  detectTimeZone,
  formatDayInZone,
  formatTimeInZone,
  zoneLabel,
} from "@/lib/booking-time";
import {
  formatDuration,
  telHref,
  validateServiceCallGuest,
  TRADES_BOOKING_HEADING,
  type PublicTradesPage,
} from "@/lib/trades";

/** The guest side of a service-call (Chronos-V for Trades) booking link. */
export function TradesBooking({ token, page }: { token: string; page: PublicTradesPage }) {
  const [serviceId, setServiceId] = useState<string | null>(page.services[0]?.id ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [timeZone, setTimeZone] = useState("UTC");
  const [zoneReady, setZoneReady] = useState(false);
  const [zoneChosen, setZoneChosen] = useState(false);
  const [booked, setBooked] = useState<{
    startsAt: string;
    title: string;
    durationMin: number;
    emailSent: boolean;
    emailOff: boolean;
  } | null>(null);
  useEffect(() => {
    setTimeZone(detectTimeZone());
    setZoneReady(true);
  }, []);
  const nowIso = useMemo(() => new Date().toISOString(), []);
  const service = page.services.find((s) => s.id === serviceId) ?? null;

  const days = useMemo(() => {
    const grouped: Array<{ key: string; first: string; slots: string[] }> = [];
    for (const slot of service?.slots ?? []) {
      const key = dayKeyInZone(slot.startsAt, timeZone);
      const existing = grouped.find((g) => g.key === key);
      if (existing) existing.slots.push(slot.startsAt);
      else grouped.push({ key, first: slot.startsAt, slots: [slot.startsAt] });
    }
    return grouped.slice(0, 15);
  }, [service, timeZone]);

  const book = useMutation({
    mutationFn: () =>
      bookPublicSlot({
        data: {
          token,
          startsAt: selected!,
          guestName: name.trim(),
          guestEmail: email.trim(),
          guestTimezone: timeZone,
          serviceId: serviceId!,
          guestPhone: phone.trim(),
          serviceAddress: address.trim(),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      }),
    onSuccess: (result) =>
      setBooked({
        startsAt: result.startsAt,
        title: result.title,
        durationMin: result.durationMin,
        emailSent: result.confirmationEmailSent,
        emailOff: result.confirmationEmailOff,
      }),
  });

  const business = page.businessName || "this business";
  const policy = (
    <section aria-labelledby="trades-policy-title" className="rounded-2xl border border-border bg-card/80 p-4">
      <h2 id="trades-policy-title" className="text-sm font-semibold text-foreground">
        No-show and reschedule policy
      </h2>
      <p className="mt-1 text-sm leading-6 text-muted-foreground" data-testid="trades-policy">
        {page.policyText}
      </p>
    </section>
  );

  if (booked) {
    return (
      <div className="mt-6 space-y-4">
        <section className="rounded-2xl bg-ink p-6 text-paper sm:p-8">
          <CalendarCheck2 className="h-7 w-7 text-leaf" aria-hidden />
          <h1 className="mt-3 font-serif text-3xl">Your service call is booked.</h1>
          <p className="mt-2 text-sm leading-6 text-paper/70">
            {booked.title} ({formatDuration(booked.durationMin)}) with {business} —{" "}
            {formatDayInZone(booked.startsAt, timeZone)} at {formatTimeInZone(booked.startsAt, timeZone)}.
          </p>
          <p className="mt-2 text-sm leading-6 text-paper/70" data-testid="booked-zone">
            Time zone: {zoneLabel(timeZone, booked.startsAt)}.{" "}
            {booked.emailSent
              ? "A confirmation email is on its way."
              : booked.emailOff
                ? "This business does not send confirmation emails, so please note the time above."
                : "We couldn't send a confirmation email to that address, so please note the time above."}
          </p>
        </section>
        {policy}
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-6">
      <header className="flex items-start gap-4">
        {page.logoUrl ? (
          <img
            src={page.logoUrl}
            alt={`${business} logo`}
            width={64}
            height={64}
            className="h-16 w-16 shrink-0 rounded-xl border border-border bg-card object-contain"
          />
        ) : null}
        <div className="min-w-0">
          {page.businessName ? (
            <p className="text-sm font-semibold text-foreground" data-testid="trades-business">
              {page.businessName}
            </p>
          ) : null}
          <h1 className="font-serif text-4xl leading-tight">{TRADES_BOOKING_HEADING}</h1>
          {page.intro ? <p className="mt-2 text-[15px] leading-7 text-muted-foreground">{page.intro}</p> : null}
          {page.phone ? (
            <a
              href={telHref(page.phone)}
              className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-2"
            >
              <Phone className="h-4 w-4" aria-hidden /> Call {page.phone}
            </a>
          ) : null}
        </div>
      </header>

      {page.serviceArea || page.communities.length > 0 ? (
        <section aria-labelledby="trades-area-title" className="rounded-2xl border border-border bg-card/80 p-4">
          <h2 id="trades-area-title" className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <MapPin className="h-4 w-4" aria-hidden /> Service area
          </h2>
          {page.serviceArea ? (
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {page.serviceArea}
              {page.radiusKm ? ` (within about ${page.radiusKm} km)` : ""}
            </p>
          ) : null}
          {page.communities.length > 0 ? (
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Communities served: {page.communities.join(", ")}
            </p>
          ) : null}
        </section>
      ) : null}

      {page.services.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card/70 p-6 text-sm text-muted-foreground">
          This business is not taking online bookings right now.
        </p>
      ) : (
        <>
          <fieldset>
            <legend className="font-serif text-xl">1. Choose a service</legend>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {page.services.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={serviceId === s.id}
                  onClick={() => {
                    setServiceId(s.id);
                    setSelected(null);
                  }}
                  className={`rounded-2xl border px-4 py-3 text-left transition-colors ${
                    serviceId === s.id ? "border-ink bg-ink text-paper" : "border-border bg-card hover:border-accent"
                  }`}
                >
                  <span className="block text-sm font-semibold">{s.name}</span>
                  <span className={`mt-0.5 flex items-center gap-1.5 text-xs ${serviceId === s.id ? "text-paper/70" : "text-muted-foreground"}`}>
                    <Clock3 className="h-3.5 w-3.5" aria-hidden /> {formatDuration(s.durationMin)}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <section aria-labelledby="trades-time-title">
            <h2 id="trades-time-title" className="font-serif text-xl">
              2. Pick a date and time
            </h2>
            {service ? (
              <p className="mt-1 text-sm text-muted-foreground" data-testid="trades-duration">
                {service.name} takes about {formatDuration(service.durationMin)}.
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-border bg-card/80 px-4 py-3 text-sm">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Globe2 className="h-4 w-4" aria-hidden /> Times are shown in
              </span>
              <TimeZonePicker
                value={timeZone}
                label={zoneReady ? zoneLabel(timeZone, nowIso) : "Finding your time zone…"}
                onChange={(zone) => {
                  setTimeZone(zone);
                  setZoneChosen(true);
                }}
              />
              <span className="text-xs text-muted-foreground">
                {zoneChosen ? "You chose this time zone." : "Detected from your device."}
              </span>
            </div>
            {days.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-border bg-card/70 p-6 text-sm text-muted-foreground">
                No free times for this service in the next two weeks. Try another service or call us.
              </p>
            ) : (
              <div className="mt-4 space-y-5">
                {days.map(({ key, first, slots }) => (
                  <section key={key}>
                    <h3 className="font-serif text-lg">{formatDayInZone(first, timeZone)}</h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {slots.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setSelected(slot)}
                          aria-pressed={selected === slot}
                          className={`min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                            selected === slot ? "border-ink bg-ink text-paper" : "border-border bg-card hover:border-accent"
                          }`}
                        >
                          {formatTimeInZone(slot, timeZone)}
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </section>

          {selected && service ? (
            <form
              className="space-y-3 rounded-2xl border border-border bg-card/90 p-5 sm:p-6"
              onSubmit={(event) => {
                event.preventDefault();
                const issue = validateServiceCallGuest({ serviceId: service.id, guestPhone: phone, serviceAddress: address });
                setProblem(issue);
                if (!issue) book.mutate();
              }}
            >
              <h2 className="font-serif text-xl">3. Your details</h2>
              <p className="text-sm text-muted-foreground" data-testid="trades-summary">
                {service.name} · {formatDuration(service.durationMin)} · {formatDayInZone(selected, timeZone)} at{" "}
                {formatTimeInZone(selected, timeZone)} ({zoneLabel(timeZone, selected)})
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="svc-guest-name">Name</Label>
                  <Input id="svc-guest-name" value={name} maxLength={120} required autoComplete="name" onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="svc-guest-phone">Phone</Label>
                  <Input id="svc-guest-phone" type="tel" value={phone} maxLength={30} required autoComplete="tel" onChange={(e) => setPhone(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="svc-guest-email">Email</Label>
                <Input id="svc-guest-email" type="email" value={email} maxLength={200} required autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="svc-guest-address">Service address</Label>
                <Input id="svc-guest-address" value={address} maxLength={300} required autoComplete="street-address" onChange={(e) => setAddress(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="svc-guest-note">Notes (optional)</Label>
                <Textarea id="svc-guest-note" value={note} maxLength={500} rows={2} className="resize-none" onChange={(e) => setNote(e.target.value)} />
              </div>
              {problem || book.isError ? (
                <p role="alert" className="text-sm text-destructive">
                  {problem ?? (book.error instanceof Error ? book.error.message : "That booking did not go through.")}
                </p>
              ) : null}
              <Button type="submit" disabled={book.isPending} className="bg-foreground text-background hover:bg-foreground/90">
                <CalendarCheck2 className="mr-1.5 h-4 w-4" aria-hidden />
                {book.isPending ? "Booking…" : "Confirm booking"}
              </Button>
            </form>
          ) : null}
        </>
      )}

      {policy}
    </div>
  );
}
