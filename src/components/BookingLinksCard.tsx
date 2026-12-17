import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Copy, Link2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  createBookingLink,
  deleteBookingLink,
  listBookingLinks,
  setBookingLinkEnabled,
} from "@/lib/release-a.functions";

/**
 * Private availability booking links: share a link, guests see only free
 * times (never your event titles) and book straight into your schedule.
 * The raw link is shown once at creation — only its hash is stored.
 */
export function BookingLinksCard() {
  const qc = useQueryClient();
  const [title, setTitle] = useState("Book a call with me");
  const [duration, setDuration] = useState("30");
  const [freshLink, setFreshLink] = useState<string | null>(null);

  const links = useQuery({ queryKey: ["booking-links"], queryFn: () => listBookingLinks() });
  const refresh = () => qc.invalidateQueries({ queryKey: ["booking-links"] });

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

      <div className="flex flex-wrap items-end gap-2">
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
                  · {link.durationMin} min · {link.bookings} booking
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
      <p className="text-xs text-muted-foreground">
        Lost a link? Delete it and create a new one — old links cannot be recovered, by design.
      </p>
    </section>
  );
}
