import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { format, isSameDay } from "date-fns";
import {
  AlertTriangle,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  LoaderCircle,
  Lock,
  RefreshCw,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { applySmartReschedule, getSmartSchedule } from "@/lib/smart-scheduling.functions";
import type {
  SmartConflict,
  SmartConflictEvent,
  SmartSchedule,
} from "@/lib/smart-scheduling";

export const smartScheduleKey = ["smart-schedule"] as const;

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

export function useSmartSchedule() {
  const load = useServerFn(getSmartSchedule);
  return useQuery({
    queryKey: smartScheduleKey,
    queryFn: () => load({ data: { timeZone: browserTimeZone() } }),
  });
}

function dayLabel(iso: string) {
  return format(new Date(iso), "EEE, MMM d");
}

function timeLabel(iso: string) {
  return format(new Date(iso), "h:mm a");
}

function rangeLabel(startIso: string, endIso: string) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  return isSameDay(start, end)
    ? `${dayLabel(startIso)} · ${timeLabel(startIso)} – ${timeLabel(endIso)}`
    : `${dayLabel(startIso)} ${timeLabel(startIso)} – ${dayLabel(endIso)} ${timeLabel(endIso)}`;
}

function durationLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

function conflictCountLabel(count: number) {
  return count === 1 ? "1 scheduling conflict" : `${count} scheduling conflicts`;
}

/** Compact banner for the Today screen. Renders nothing when there is nothing to fix. */
export function ConflictBanner() {
  const { data } = useSmartSchedule();
  if (!data || data.conflicts.length === 0) return null;
  const count = data.conflicts.length;
  return (
    <section
      aria-label="Scheduling conflicts"
      className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3"
    >
      <div className="flex min-w-0 items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">
            {conflictCountLabel(count)}
            {data.truncated ? " or more" : ""} in the next {data.horizonDays} days
          </p>
          <p className="text-xs text-muted-foreground">
            Events overlap. See them and move one to a free time in one tap.
          </p>
        </div>
      </div>
      <Button asChild size="sm" className="shrink-0">
        <Link to="/smart-scheduling">Review</Link>
      </Button>
    </section>
  );
}

type Applied = {
  eventId: string;
  title: string;
  movedTo: string;
  note: string;
  previousStart: string;
};

export function SmartSchedulingPanel() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch, isFetching } = useSmartSchedule();
  const apply = useServerFn(applySmartReschedule);
  const [pending, setPending] = useState<string | null>(null);
  const [applied, setApplied] = useState<Applied | null>(null);
  const [failures, setFailures] = useState<Record<string, string>>({});

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: smartScheduleKey }),
      queryClient.invalidateQueries({ queryKey: ["appointments"] }),
      queryClient.invalidateQueries({ queryKey: ["day-replan-preview"] }),
    ]);
  };

  const mutation = useMutation({
    mutationFn: (input: { id: string; startsAt: string; allowOverlap: boolean }) =>
      apply({ data: input }),
  });

  async function move(event: SmartConflictEvent, startsAt: string) {
    const key = `${event.id}@${startsAt}`;
    setPending(key);
    setFailures((current) => {
      const { [event.id]: _removed, ...rest } = current;
      return rest;
    });
    try {
      const result = await mutation.mutateAsync({ id: event.id, startsAt, allowOverlap: false });
      if (!result.ok) {
        setFailures((current) => ({ ...current, [event.id]: result.message }));
        toast.error(`“${event.title}” was not moved`, { description: result.message });
        await refresh();
        return;
      }
      const movedTo = `${dayLabel(startsAt)} at ${timeLabel(startsAt)}`;
      setApplied({
        eventId: event.id,
        title: event.title,
        movedTo,
        note: result.message,
        previousStart: result.previous?.startsAt ?? event.startsAt,
      });
      toast.success(`Moved “${event.title}” to ${movedTo}`, { description: result.message });
      await refresh();
    } catch {
      const message = "Something went wrong and the event was not moved. Please try again.";
      setFailures((current) => ({ ...current, [event.id]: message }));
      toast.error(`“${event.title}” was not moved`, { description: message });
    } finally {
      setPending(null);
    }
  }

  async function undo(target: Applied) {
    setPending(`undo:${target.eventId}`);
    try {
      const result = await mutation.mutateAsync({
        id: target.eventId,
        startsAt: target.previousStart,
        allowOverlap: true,
      });
      if (!result.ok) {
        toast.error(`Couldn't put “${target.title}” back`, { description: result.message });
        return;
      }
      setApplied(null);
      toast.success(`“${target.title}” is back at its original time`);
      await refresh();
    } catch {
      toast.error(`Couldn't put “${target.title}” back`, {
        description: "Please try again in a moment.",
      });
    } finally {
      setPending(null);
    }
  }

  if (isLoading) {
    return (
      <div role="status" aria-label="Checking your schedule" className="mt-6 space-y-3">
        <div className="h-24 animate-pulse rounded-2xl bg-secondary" />
        <div className="h-40 animate-pulse rounded-2xl bg-secondary" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div role="alert" className="mt-6 rounded-2xl border border-border bg-card p-5">
        <p className="text-sm font-medium text-foreground">
          Your schedule couldn't be checked right now.
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Nothing was changed. Check your connection and try again.
        </p>
        <Button className="mt-4 min-h-11" variant="outline" onClick={() => void refetch()}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden /> Try again
        </Button>
      </div>
    );
  }

  const count = data.conflicts.length;

  return (
    <div className="mt-6 space-y-4">
      <Summary data={data} count={count} refreshing={isFetching} onRefresh={() => void refetch()} />

      {applied ? (
        <div
          role="status"
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 px-4 py-3"
        >
          <div className="flex min-w-0 items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                Moved “{applied.title}” to {applied.movedTo}
              </p>
              <p className="text-xs text-muted-foreground">{applied.note}</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0"
            disabled={pending !== null}
            onClick={() => void undo(applied)}
            aria-label={`Undo: put ${applied.title} back at its original time`}
          >
            {pending === `undo:${applied.eventId}` ? (
              <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
            )}
            Undo
          </Button>
        </div>
      ) : null}

      {count === 0 ? (
        <NoConflicts data={data} />
      ) : (
        <ul className="space-y-4" aria-label="Scheduling conflicts">
          {data.conflicts.map((conflict) => (
            <ConflictCard
              key={conflict.id}
              conflict={conflict}
              pending={pending}
              failures={failures}
              onMove={(event, startsAt) => void move(event, startsAt)}
            />
          ))}
        </ul>
      )}

      {data.truncated ? (
        <p className="text-sm text-muted-foreground">
          Showing the first {count} conflicts. Fix these and more will appear here.
        </p>
      ) : null}
    </div>
  );
}

function connectionNames(data: SmartSchedule) {
  const names: string[] = [];
  if (data.connections.google) names.push("Google Calendar");
  if (data.connections.outlook) names.push("Outlook");
  if (data.connections.imported) names.push("imported calendars");
  return names;
}

function Summary({
  data,
  count,
  refreshing,
  onRefresh,
}: {
  data: SmartSchedule;
  count: number;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const names = connectionNames(data);
  return (
    <section
      aria-label="Smart scheduling summary"
      className="rounded-2xl border border-border bg-card p-5"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="font-serif text-2xl text-foreground" role="status">
            {count === 0
              ? "No conflicts"
              : `${conflictCountLabel(count)}${data.truncated ? " or more" : ""}`}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Checked {data.eventsChecked} timed {data.eventsChecked === 1 ? "event" : "events"} over
            the next {data.horizonDays} days
            {names.length > 0 ? `, including ${names.join(", ")}` : ""}. All-day events and
            invitations you declined are left out.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="min-h-11 shrink-0"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Check my schedule again"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
          <span className="ml-1.5 hidden sm:inline">Check again</span>
        </Button>
      </div>
      <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
        Suggested times stay inside your working hours, {data.workHours.start}–{data.workHours.end}{" "}
        ({data.timeZone.replace(/_/g, " ")}), and avoid lunch, travel time and everything else on
        your schedule.{" "}
        <Link to="/planner/preferences" className="font-medium text-accent underline underline-offset-2">
          Change working hours
        </Link>
      </p>
    </section>
  );
}

function NoConflicts({ data }: { data: SmartSchedule }) {
  const connected = connectionNames(data).length > 0;
  return (
    <section className="rounded-2xl border border-border bg-card p-6 text-center">
      {connected ? (
        <>
          <CheckCircle2 className="mx-auto h-8 w-8 text-accent" aria-hidden />
          <h2 className="mt-3 font-serif text-xl text-foreground">Nothing overlaps</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {data.eventsChecked === 0
              ? `There are no timed events in the next ${data.horizonDays} days to check.`
              : `None of your timed events in the next ${data.horizonDays} days overlap.`}
          </p>
        </>
      ) : (
        <>
          <CalendarPlus className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 font-serif text-xl text-foreground">No calendar is connected yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {data.eventsChecked === 0
              ? "There is nothing to check yet. Connect Google Calendar or Outlook and overlaps between your calendars will show up here."
              : `Only the ${data.eventsChecked} ${data.eventsChecked === 1 ? "event" : "events"} you added in Chronos-V ${data.eventsChecked === 1 ? "was" : "were"} checked, and none overlap. Connect a calendar to check those too.`}
          </p>
          <Button asChild className="mt-4 min-h-11">
            <Link to="/setup/sync">Connect a calendar</Link>
          </Button>
        </>
      )}
    </section>
  );
}

function ConflictCard({
  conflict,
  pending,
  failures,
  onMove,
}: {
  conflict: SmartConflict;
  pending: string | null;
  failures: Record<string, string>;
  onMove: (event: SmartConflictEvent, startsAt: string) => void;
}) {
  return (
    <li className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold">
          <CalendarClock className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">
            {conflict.events.length} events overlap
          </h2>
          <p className="text-sm text-muted-foreground">
            {rangeLabel(conflict.overlapStart, conflict.overlapEnd)}
          </p>
          {conflict.likelyDuplicate ? (
            <p className="mt-1 text-xs text-muted-foreground">
              These have the same name and time, so this may be one event showing up from two
              calendars.
            </p>
          ) : null}
        </div>
      </div>

      <ul className="mt-4 space-y-3">
        {conflict.events.map((event) => (
          <li key={event.id} className="rounded-xl border border-border/70 bg-background p-3 sm:p-4">
            <div className="min-w-0">
              <p className="break-words text-[15px] font-medium text-foreground">{event.title}</p>
              <p className="text-sm text-muted-foreground">
                {rangeLabel(event.startsAt, event.endsAt)} · {durationLabel(event.durationMin)}
              </p>
              <p className="mt-1.5 inline-block max-w-full break-words rounded-full border border-border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                <span className="sr-only">From: </span>
                {event.sourceLabel}
              </p>
            </div>

            {!event.movable ? (
              <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {event.unmovableReason ?? "Chronos-V can't move this event."}
              </p>
            ) : event.suggestions.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                No free {durationLabel(event.durationMin)} slot was found inside your working hours
                in the next 14 days.
              </p>
            ) : (
              <div className="mt-3">
                <p id={`move-${conflict.id}-${event.id}`} className="text-xs font-medium text-foreground">
                  Move this to the next free time:
                </p>
                <div
                  role="group"
                  aria-labelledby={`move-${conflict.id}-${event.id}`}
                  className="mt-2 flex flex-wrap gap-2"
                >
                  {event.suggestions.map((slot) => {
                    const key = `${event.id}@${slot.startsAt}`;
                    return (
                      <Button
                        key={slot.startsAt}
                        type="button"
                        variant="outline"
                        className="min-h-11 rounded-full px-4"
                        disabled={pending !== null}
                        onClick={() => onMove(event, slot.startsAt)}
                        aria-label={`Move ${event.title} to ${format(new Date(slot.startsAt), "EEEE, MMMM d")} from ${timeLabel(slot.startsAt)} to ${timeLabel(slot.endsAt)}`}
                      >
                        {pending === key ? (
                          <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
                        ) : null}
                        {dayLabel(slot.startsAt)} · {timeLabel(slot.startsAt)}
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}

            {failures[event.id] ? (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                Not moved. {failures[event.id]}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </li>
  );
}
