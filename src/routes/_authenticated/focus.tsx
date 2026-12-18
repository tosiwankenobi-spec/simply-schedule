import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  CheckCircle2,
  Coffee,
  ListTodo,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PreparationAssistant } from "@/components/PreparationAssistant";
import { WorkspaceHeader } from "@/components/WorkspaceHeader";
import {
  currentCommitment,
  focusSegments,
  formatCountdown,
  pickFocusTask,
} from "@/lib/focus-mode";
import { getNotificationPrefs } from "@/lib/notifications.functions";
import { useScheduleEvents } from "@/lib/schedule-hub";
import { listTasks, setTaskStatus } from "@/lib/tasks.functions";

export const Route = createFileRoute("/_authenticated/focus")({
  component: FocusPage,
  head: () => ({
    meta: [
      { title: "Focus · Chronos-V" },
      { name: "robots", content: "noindex, nofollow" },
      {
        name: "description",
        content:
          "One thing at a time: the next task that fits your free gap, a focus timer, and leave-by preparation for what is next.",
      },
    ],
  }),
});

function FocusPage() {
  const qc = useQueryClient();
  const tasks = useQuery({ queryKey: ["tasks"], queryFn: () => listTasks() });
  const events = useScheduleEvents();
  const prefs = useQuery({
    queryKey: ["notif-prefs"],
    queryFn: () => getNotificationPrefs(),
  });

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [skipped, setSkipped] = useState<string[]>([]);
  const [segmentIndex, setSegmentIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const deadlineRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const pick = useMemo(
    () => pickFocusTask(tasks.data ?? [], events.data ?? [], nowMs, skipped),
    [tasks.data, events.data, nowMs, skipped],
  );
  const current = useMemo(
    () => currentCommitment(events.data ?? [], nowMs),
    [events.data, nowMs],
  );
  const segments = useMemo(
    () => (pick ? focusSegments(pick.task.estimated_min) : []),
    [pick],
  );
  const segment = segments[Math.min(segmentIndex, Math.max(0, segments.length - 1))];

  // Reset the timer whenever the picked task changes.
  const pickId = pick?.task.id ?? null;
  const [timerFor, setTimerFor] = useState<string | null>(null);
  if (pickId !== timerFor) {
    setTimerFor(pickId);
    setSegmentIndex(0);
    setRunning(false);
    deadlineRef.current = null;
    setSecondsLeft(segments[0] ? segments[0].minutes * 60 : null);
  }

  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => {
      if (deadlineRef.current === null) return;
      const left = Math.max(0, Math.round((deadlineRef.current - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        setRunning(false);
        deadlineRef.current = null;
        toast.success(
          segment?.kind === "break" ? "Break over — back to it." : "Focus block done. Take the break.",
        );
        if (segmentIndex < segments.length - 1) {
          const nextIndex = segmentIndex + 1;
          setSegmentIndex(nextIndex);
          setSecondsLeft(segments[nextIndex]!.minutes * 60);
        }
      }
    }, 500);
    return () => clearInterval(tick);
  }, [running, segment, segmentIndex, segments]);

  const complete = useMutation({
    mutationFn: (id: string) => setTaskStatus({ data: { id, status: "done" } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tasks"] });
      toast.success("Done. Next one is up.");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not complete that task."),
  });

  function toggleTimer() {
    if (running) {
      setRunning(false);
      deadlineRef.current = null;
      return;
    }
    const seconds = secondsLeft ?? (segment ? segment.minutes * 60 : 25 * 60);
    deadlineRef.current = Date.now() + seconds * 1000;
    setRunning(true);
  }

  const prepAppointments = (events.data ?? []).map((event) => ({
    id: event.id,
    title: event.title,
    starts_at: event.starts_at,
    location: event.location,
    notes: event.notes,
    is_all_day: event.is_all_day,
  }));

  return (
    <div className="verolane-wash relative min-h-screen bg-background">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      <div className="relative mx-auto max-w-[1180px] px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
        <WorkspaceHeader
          eyebrow="Focus execution"
          title={
            <>
              One thing, <span className="text-accent italic">right now.</span>
            </>
          }
          description="Chronos-V picks the task that fits the gap before your next commitment. Work the timer, mark it done, and the next one steps up."
        />

        {tasks.isPending || events.isPending ? (
          <div role="status" aria-label="Loading your focus pick" className="mt-8 grid gap-6 xl:grid-cols-2">
            <div className="h-72 animate-pulse rounded-3xl bg-secondary" />
            <div className="h-72 animate-pulse rounded-3xl bg-secondary" />
            <span className="sr-only">Loading…</span>
          </div>
        ) : tasks.isError || events.isError ? (
          <div role="alert" className="mt-8 rounded-3xl border border-border bg-card p-6">
            <h2 className="font-serif text-2xl text-foreground">Couldn't load your focus pick</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Check your connection and try again — nothing was changed.
            </p>
            <Button
              className="mt-4"
              onClick={() => {
                void tasks.refetch();
                void events.refetch();
              }}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" /> Try again
            </Button>
          </div>
        ) : (
        <div className="mt-8 grid items-start gap-6 xl:grid-cols-2">
          <section className="rounded-3xl bg-ink p-6 text-paper shadow-[0_24px_55px_rgba(0,46,40,0.18)] sm:p-8">
            {current ? (
              <>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-leaf">
                  Happening now
                </p>
                <h2 className="mt-2 font-serif text-3xl">{current.title}</h2>
                <p className="mt-2 text-sm text-paper/60">
                  Started {format(new Date(current.starts_at), "h:mm a")}
                  {current.ends_at
                    ? ` · ends ${format(new Date(current.ends_at), "h:mm a")}`
                    : ""}
                  . Focus picks resume after it.
                </p>
              </>
            ) : pick ? (
              <>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-leaf">
                  {segment?.kind === "break" ? "Break" : "Focus on"}
                </p>
                <h2 className="mt-2 font-serif text-3xl leading-tight">{pick.task.title}</h2>
                <p className="mt-2 text-sm text-paper/60">
                  {pick.reason} Estimated {pick.task.estimated_min} min
                  {pick.nextEvent
                    ? ` · next: ${pick.nextEvent.title} at ${format(new Date(pick.nextEvent.starts_at), "h:mm a")}`
                    : " · nothing else scheduled"}
                  .
                </p>

                <p
                  role="timer"
                  className="mt-6 font-serif text-7xl tabular-nums"
                  aria-label={`Time left ${formatCountdown(secondsLeft ?? (segment?.minutes ?? 25) * 60)}${running ? ", running" : ", paused"}`}
                >
                  {formatCountdown(secondsLeft ?? (segment?.minutes ?? 25) * 60)}
                </p>
                <p aria-live="polite" className="sr-only">
                  {running ? "Timer running" : "Timer paused"}
                </p>
                <p className="mt-1 text-sm text-paper/60">
                  {segment?.label}
                  {segments.length > 1
                    ? ` · block ${Math.min(segmentIndex + 1, segments.length)} of ${segments.length}`
                    : ""}
                </p>

                <div className="mt-6 flex flex-wrap gap-2">
                  <Button
                    onClick={toggleTimer}
                    className="bg-paper text-ink hover:bg-paper/90"
                  >
                    {running ? (
                      <>
                        <Pause className="mr-1.5 h-4 w-4" /> Pause
                      </>
                    ) : (
                      <>
                        <Play className="mr-1.5 h-4 w-4" />{" "}
                        {secondsLeft !== null && segment && secondsLeft < segment.minutes * 60
                          ? "Resume"
                          : "Start"}
                      </>
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    className="bg-paper/10 text-paper hover:bg-paper/20"
                    onClick={() => {
                      setRunning(false);
                      deadlineRef.current = null;
                      setSegmentIndex(0);
                      setSecondsLeft(segments[0] ? segments[0].minutes * 60 : null);
                    }}
                  >
                    <RotateCcw className="mr-1.5 h-4 w-4" /> Reset
                  </Button>
                  <Button
                    variant="ghost"
                    className="bg-paper/10 text-paper hover:bg-paper/20"
                    disabled={complete.isPending}
                    onClick={() => complete.mutate(pick.task.id)}
                  >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" /> Done
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-paper/70 hover:bg-paper/10 hover:text-paper"
                    onClick={() => setSkipped([...skipped, pick.task.id])}
                  >
                    <SkipForward className="mr-1.5 h-4 w-4" /> Not now
                  </Button>
                </div>
                {segment?.kind === "break" && (
                  <p className="mt-4 inline-flex items-center gap-2 text-sm text-leaf">
                    <Coffee className="h-4 w-4" /> Stand up, water, look at something far away.
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-leaf">
                  All clear
                </p>
                <h2 className="mt-2 font-serif text-3xl">No open tasks to focus on.</h2>
                <p className="mt-2 text-sm text-paper/60">
                  {skipped.length > 0
                    ? "You skipped everything for now — reset to see them again."
                    : "Capture the next thing and it will step up here."}
                </p>
                <div className="mt-6 flex gap-2">
                  {skipped.length > 0 && (
                    <Button
                      onClick={() => setSkipped([])}
                      className="bg-paper text-ink hover:bg-paper/90"
                    >
                      <RotateCcw className="mr-1.5 h-4 w-4" /> Show skipped
                    </Button>
                  )}
                  <Button asChild variant="ghost" className="bg-paper/10 text-paper hover:bg-paper/20">
                    <Link to="/tasks">
                      <ListTodo className="mr-1.5 h-4 w-4" /> Task backlog
                    </Link>
                  </Button>
                </div>
              </>
            )}
          </section>

          <PreparationAssistant appointments={prepAppointments} preferences={prefs.data} />
        </div>
        )}
      </div>
    </div>
  );
}
