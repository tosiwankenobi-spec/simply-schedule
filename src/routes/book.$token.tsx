import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format, isSameDay } from "date-fns";
import { CalendarCheck2, CalendarX2, Clock3, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { bookPublicSlot, getPublicBookingPage } from "@/lib/release-a.functions";

export const Route = createFileRoute("/book/$token")({
  component: BookingPage,
  head: () => ({
    meta: [
      { title: "Book a time · Chronos-V" },
      {
        name: "description",
        content: "Pick a free time. You only see availability — never anyone's calendar details.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});

function BookingPage() {
  const { token } = Route.useParams();
  const page = useQuery({
    queryKey: ["public-booking", token],
    queryFn: () => getPublicBookingPage({ data: { token } }),
    retry: false,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [booked, setBooked] = useState<{ startsAt: string; title: string } | null>(null);

  const book = useMutation({
    mutationFn: () =>
      bookPublicSlot({
        data: {
          token,
          startsAt: selected!,
          guestName: name.trim(),
          guestEmail: email.trim(),
          note: note.trim() || undefined,
        },
      }),
    onSuccess: (result) => setBooked({ startsAt: result.startsAt, title: result.title }),
  });

  const days = useMemo(() => {
    if (!page.data?.found) return [];
    const grouped: Array<{ day: Date; slots: string[] }> = [];
    for (const slot of page.data.slots) {
      const date = new Date(slot.startsAt);
      const existing = grouped.find((g) => isSameDay(g.day, date));
      if (existing) existing.slots.push(slot.startsAt);
      else grouped.push({ day: date, slots: [slot.startsAt] });
    }
    return grouped.slice(0, 14);
  }, [page.data]);

  return (
    <main id="main-content" tabIndex={-1} className="verolane-wash relative min-h-screen bg-background outline-none">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      <div className="relative mx-auto max-w-[820px] px-4 py-10 sm:px-6">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
          Chronos-V booking
        </p>

        {page.isLoading ? (
          <p className="mt-6 text-sm text-muted-foreground">Loading available times…</p>
        ) : !page.data?.found ? (
          <section className="mt-6 rounded-2xl border border-border bg-card/90 p-6">
            <CalendarX2 className="h-6 w-6 text-muted-foreground" />
            <h1 className="mt-3 font-serif text-2xl">This booking link is not available.</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              It may have expired or been turned off. Ask the person who sent it for a fresh
              link.
            </p>
          </section>
        ) : booked ? (
          <section className="mt-6 rounded-2xl bg-ink p-6 text-paper sm:p-8">
            <CalendarCheck2 className="h-7 w-7 text-leaf" />
            <h1 className="mt-3 font-serif text-3xl">You are booked.</h1>
            <p className="mt-2 text-sm leading-6 text-paper/70">
              {booked.title} — {format(new Date(booked.startsAt), "EEEE, MMMM d")} at{" "}
              {format(new Date(booked.startsAt), "h:mm a")} your time. It is in their schedule
              now; they have been notified.
            </p>
          </section>
        ) : (
          <>
            <h1 className="mt-2 font-serif text-4xl leading-tight">{page.data.title}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="h-4 w-4" /> {page.data.durationMin} minutes
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" /> You only see free times — no calendar
                details.
              </span>
              <span>Times shown in your timezone.</span>
            </p>

            {days.length === 0 ? (
              <p className="mt-8 rounded-2xl border border-dashed border-border bg-card/70 p-6 text-sm text-muted-foreground">
                No free times in the next two weeks. Try again later, or ask for another link.
              </p>
            ) : (
              <div className="mt-8 space-y-6">
                {days.map(({ day, slots }) => (
                  <section key={day.toISOString()}>
                    <h2 className="font-serif text-lg">{format(day, "EEEE, MMMM d")}</h2>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {slots.map((slot) => (
                        <button
                          key={slot}
                          onClick={() => setSelected(slot)}
                          aria-pressed={selected === slot}
                          className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                            selected === slot
                              ? "border-ink bg-ink text-paper"
                              : "border-border bg-card hover:border-accent"
                          }`}
                        >
                          {format(new Date(slot), "h:mm a")}
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {selected && (
              <form
                className="mt-8 space-y-3 rounded-2xl border border-border bg-card/90 p-5 sm:p-6"
                onSubmit={(event) => {
                  event.preventDefault();
                  book.mutate();
                }}
              >
                <h2 className="font-serif text-xl">
                  {format(new Date(selected), "EEEE, MMMM d")} at{" "}
                  {format(new Date(selected), "h:mm a")}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="guest-name">Your name</Label>
                    <Input
                      id="guest-name"
                      value={name}
                      maxLength={120}
                      required
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="guest-email">Your email</Label>
                    <Input
                      id="guest-email"
                      type="email"
                      value={email}
                      maxLength={200}
                      required
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="guest-note">Anything they should know? (optional)</Label>
                  <Textarea
                    id="guest-note"
                    value={note}
                    maxLength={500}
                    rows={2}
                    className="resize-none"
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
                {book.isError && (
                  <p className="text-sm text-destructive">
                    {book.error instanceof Error
                      ? book.error.message
                      : "That booking did not go through."}
                  </p>
                )}
                <Button
                  type="submit"
                  disabled={book.isPending || !name.trim() || !email.trim()}
                  className="bg-foreground text-background hover:bg-foreground/90"
                >
                  <CalendarCheck2 className="mr-1.5 h-4 w-4" />
                  {book.isPending ? "Booking…" : "Confirm booking"}
                </Button>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
