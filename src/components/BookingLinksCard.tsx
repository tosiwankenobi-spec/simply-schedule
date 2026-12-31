import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusPrompt, usePlan } from "@/components/PlusGate";
import { format } from "date-fns";
import { CalendarClock, Copy, Link2, MailCheck, Trash2, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  createBookingLink,
  deleteBookingLink,
  listBookingLinks,
  listHostBookings,
  markBookingNoShow,
  setBookingLinkEnabled,
  type HostBooking,
} from "@/lib/release-a.functions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { zoneLabel } from "@/lib/booking-time";

/**
 * Private availability booking links: share a link, guests see only free
 * times (never your event titles) and book straight into your schedule.
 * The raw link is shown once at creation — only its hash is stored.
 */
export function BookingLinksCard() {
  const qc = useQueryClient();
  const plan = usePlan();
  const [title, setTitle] = useState("Book a call with me");
  const [duration, setDuration] = useState("30");
  const [freshLink, setFreshLink] = useState<string | null>(null);

  const links = useQuery({ queryKey: ["booking-links"], queryFn: () => listBookingLinks() });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["booking-links"] });
    void qc.invalidateQueries({ queryKey: ["host-bookings"] });
    void qc.invalidateQueries({ queryKey: ["onboarding-checklist"] });
  };

  const create = useMutation({
    mutationFn: () =>
      createBookingLink({
        data: {
          title: title.trim() || "Book a call with me",
          durationMin: Math.min(240, Math.max(10, Number(duration) || 30)),
          bufferMin: 10,
          daysAhead: 14,
          workStartMin: 9 * 60,
          workEndMin: 17 * 60,
          tzOffsetMin: new Date().getTimezoneOffset(),
          expiresInDays: 90,
        },
      }),
    onSuccess: (result) => {
      setFreshLink(`${window.location.origin}${result.path}`);
      refresh();
      toast.success("Booking link created — copy it now, it is shown once.");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not create the link."),
  });

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card/90 p-5 shadow-[0_18px_45px_rgba(0,46,40,0.04)] sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-ink">
          <CalendarClock className="h-4.5 w-4.5" />
        </span>
        <div>
          <h2 className="font-serif text-2xl">Private booking links</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Share a link and people book a free slot — weekdays 9–5 your time, next 14 days.
            They only ever see free times, never your event titles. Bookings land in your
            schedule and push to your devices.
          </p>
        </div>
      </div>

      {plan.isFree ? (
        <PlusPrompt feature="booking_links" compact />
      ) : null}

      <div className={plan.isFree ? "hidden" : "flex flex-wrap items-end gap-2"}>
        <div className="min-w-52 flex-1 space-y-1.5">
          <Label htmlFor="booking-title">Link title</Label>
          <Input
            id="booking-title"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="w-28 space-y-1.5">
          <Label htmlFor="booking-duration">Minutes</Label>
          <Input
            id="booking-duration"
            type="number"
            min={10}
            max={240}
            step={5}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </div>
        <Button onClick={() => create.mutate()} disabled={create.isPending}>
          <Link2 className="mr-1.5 h-4 w-4" />
          {create.isPending ? "Creating…" : "Create link"}
        </Button>
      </div>

      {freshLink && (
        <div className="flex items-center gap-2 rounded-xl bg-ink px-4 py-3 text-paper">
          <span className="min-w-0 flex-1 truncate text-sm">{freshLink}</span>
          <Button
            size="sm"
            variant="ghost"
            className="shrink-0 bg-paper text-ink hover:bg-paper/90"
            onClick={async () => {
              await navigator.clipboard.writeText(freshLink);
              toast.success("Link copied.");
            }}
          >
            <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy
          </Button>
        </div>
      )}

      {links.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading your links…</p>
      ) : (links.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No booking links yet.</p>
      ) : (
        <ul className="space-y-2">
          {(links.data ?? []).map((link) => (
            <li
              key={link.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-sm"
            >
              <span className="min-w-0 flex-1">
                <span className="font-medium">{link.title}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {link.trades ? "Service calls" : `${link.durationMin} min`} · {link.bookings} booking
                  {link.bookings === 1 ? "" : "s"}
                  {link.expiresAt
                    ? ` · expires ${new Date(link.expiresAt).toLocaleDateString()}`
                    : ""}
                </span>
              </span>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                {link.enabled ? "On" : "Off"}
                <Switch
                  checked={link.enabled}
                  aria-label={`Enable ${link.title}`}
                  onCheckedChange={async (enabled) => {
                    await setBookingLinkEnabled({ data: { id: link.id, enabled } });
                    refresh();
                  }}
                />
              </label>
              <button
                aria-label={`Delete ${link.title}`}
                className="text-muted-foreground hover:text-destructive"
                onClick={async () => {
                  await deleteBookingLink({ data: { id: link.id } });
                  refresh();
                  toast.success("Link deleted. Anyone holding it can no longer book.");
                }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <HostBookings />

      <p className="text-xs text-muted-foreground">
        Lost a link? Delete it and create a new one — old links cannot be recovered, by design.
      </p>
    </section>
  );
}


const STATUS_LABEL: Record<HostBooking["status"], string> = {
  upcoming: "Upcoming",
  "in-progress": "Happening now",
  completed: "Completed",
  "no-show": "No-show",
  cancelled: "Cancelled",
};

const FOLLOW_UP_LABEL: Record<string, string> = {
  sent: "Follow-up emailed",
  suppressed: "Guest has emails turned off — no follow-up sent",
  failed: "Follow-up email failed",
  no_link: "No follow-up sent — booking link is off",
  sending: "Sending follow-up…",
};

/** Recent and upcoming bookings, with the no-show follow-up action. */
function HostBookings() {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState<HostBooking | null>(null);
  const bookings = useQuery({
    queryKey: ["host-bookings"],
    queryFn: () => listHostBookings(),
  });
  const noShow = useMutation({
    mutationFn: (id: string) => markBookingNoShow({ data: { id } }),
    onSuccess: (result) => {
      if (result.email === "sent") toast.success(result.message);
      else if (result.email === "failed") toast.error(result.message);
      else toast(result.message);
      void qc.invalidateQueries({ queryKey: ["host-bookings"] });
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Couldn't mark that as a no-show."),
  });

  const list = bookings.data ?? [];
  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="font-serif text-lg">Bookings</h3>
      {bookings.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading bookings…</p>
      ) : bookings.isError ? (
        <p className="text-sm text-destructive">Couldn't load your bookings.</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nobody has booked yet. Bookings from the last 30 days and upcoming ones appear here.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((booking) => (
            <li
              key={booking.id}
              data-booking-status={booking.status}
              className="grid grid-cols-[minmax(0,1fr)] gap-2 rounded-xl border border-border px-3 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{booking.guestName}</span>
                  <Badge
                    variant={
                      booking.status === "no-show" || booking.status === "cancelled"
                        ? "outline"
                        : "secondary"
                    }
                  >
                    {STATUS_LABEL[booking.status]}
                  </Badge>
                </p>
                <p className="mt-0.5 break-words text-muted-foreground">
                  {booking.linkTitle} · {format(new Date(booking.startsAt), "EEE, MMM d 'at' h:mm a")}{" "}
                  your time · {booking.guestEmail}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {booking.guestTimezone
                    ? `Guest's time zone: ${zoneLabel(booking.guestTimezone, booking.startsAt)}`
                    : "Guest's time zone not recorded"}
                  {booking.reminder24hSentAt || booking.reminder1hSentAt ? (
                    <span className="ml-2 inline-flex items-center gap-1">
                      <MailCheck className="h-3 w-3" aria-hidden />
                      {[
                        booking.reminder24hSentAt ? "day-before" : null,
                        booking.reminder1hSentAt ? "hour-before" : null,
                      ]
                        .filter(Boolean)
                        .join(" and ")}{" "}
                      reminder emailed
                    </span>
                  ) : null}
                </p>
                {booking.noShowEmailState ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {FOLLOW_UP_LABEL[booking.noShowEmailState] ?? booking.noShowEmailState}
                  </p>
                ) : null}
              </div>
              {booking.canMarkNoShow ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={noShow.isPending}
                  onClick={() => setConfirming(booking)}
                >
                  <UserX className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Mark as no-show
                </Button>
              ) : booking.status === "no-show" && booking.noShowEmailState === "failed" ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={noShow.isPending}
                  onClick={() => noShow.mutate(booking.id)}
                >
                  Send follow-up again
                </Button>
              ) : booking.status === "upcoming" ? (
                <span className="text-xs text-muted-foreground">{booking.noShowBlockedReason}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark {confirming?.guestName} as a no-show?</AlertDialogTitle>
            <AlertDialogDescription>
              Chronos-V will email {confirming?.guestEmail} one polite note saying you missed each
              other, with a link to pick a new time. The email can't be unsent, and it is only
              ever sent once for this booking.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirming) noShow.mutate(confirming.id);
                setConfirming(null);
              }}
            >
              Mark no-show and email guest
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
