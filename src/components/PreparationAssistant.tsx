import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { CarFront, Check, ClipboardList, MapPin, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { navigationUrl } from "@/lib/notification-actions";
import {
  buildPreparationPlan,
  nextPreparatable,
  type PrepAppointment,
} from "@/lib/preparation";
import type { TravelPreferences } from "@/lib/travel-intelligence";

/**
 * Preparation assistant + leave-by: for the next appointment, when to start
 * getting ready, when to walk out, and a tick-off checklist. Checklist state
 * is per-appointment in localStorage so it survives a refresh.
 */
export function PreparationAssistant({
  appointments,
  preferences,
}: {
  appointments: PrepAppointment[];
  preferences?: TravelPreferences;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const next = useMemo(() => nextPreparatable(appointments, nowMs), [appointments, nowMs]);
  const plan = useMemo(
    () => (next ? buildPreparationPlan(next, preferences, nowMs) : null),
    [next, preferences, nowMs],
  );

  const storageKey = plan ? `chronos-prep-${plan.appointmentId}` : null;
  const [checked, setChecked] = useState<string[]>([]);
  useEffect(() => {
    if (!storageKey) return;
    try {
      setChecked(JSON.parse(localStorage.getItem(storageKey) ?? "[]") as string[]);
    } catch {
      setChecked([]);
    }
  }, [storageKey]);

  if (!plan) {
    return (
      <section className="rounded-2xl border border-dashed border-border bg-card/70 p-5 text-sm text-muted-foreground">
        Nothing coming up to prepare for. When an appointment is next, Chronos-V will work
        out when to get ready and when to leave.
      </section>
    );
  }

  const toggle = (id: string) => {
    const nextChecked = checked.includes(id)
      ? checked.filter((c) => c !== id)
      : [...checked, id];
    setChecked(nextChecked);
    if (storageKey) localStorage.setItem(storageKey, JSON.stringify(nextChecked));
  };

  return (
    <section
      className={`rounded-2xl border p-5 shadow-[0_18px_45px_rgba(0,46,40,0.05)] sm:p-6 ${
        plan.status === "leave_now"
          ? "border-accent bg-accent/10"
          : "border-border bg-card/90"
      }`}
      aria-label="Preparation assistant"
    >
      <div className="flex items-center gap-2 text-accent">
        <ClipboardList className="h-4 w-4" />
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em]">
          Preparation assistant
        </p>
      </div>
      <h2 className="mt-2 font-serif text-2xl">{plan.headline}</h2>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span>Starts {format(new Date(plan.startsAt), "h:mm a")}</span>
        {plan.location && (
          <span className="inline-flex items-center gap-1">
            {plan.online ? <Video className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />}
            {plan.online ? "Online" : plan.location}
          </span>
        )}
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-secondary/60 px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Start getting ready
          </p>
          <p className="mt-1 font-serif text-xl">{format(new Date(plan.prepareAt), "h:mm a")}</p>
        </div>
        {plan.leaveAt ? (
          <div className="rounded-xl bg-ink px-4 py-3 text-paper">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-paper/60">
              Leave by
            </p>
            <p className="mt-1 font-serif text-xl">{format(new Date(plan.leaveAt), "h:mm a")}</p>
            {plan.travelMinutes !== null && (
              <p className="text-xs text-paper/60">{plan.travelMinutes} min travel + buffer</p>
            )}
          </div>
        ) : (
          <div className="rounded-xl bg-ink px-4 py-3 text-paper">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-paper/60">
              Join by
            </p>
            <p className="mt-1 font-serif text-xl">{format(new Date(plan.startsAt), "h:mm a")}</p>
            <p className="text-xs text-paper/60">No travel needed</p>
          </div>
        )}
        <div className="flex items-center">
          {!plan.online && plan.location && (
            <Button asChild variant="outline" className="w-full bg-card/80">
              <a href={navigationUrl(plan.location)} target="_blank" rel="noreferrer">
                <CarFront className="mr-1.5 h-4 w-4" /> Directions
              </a>
            </Button>
          )}
        </div>
      </div>

      {plan.checklist.length > 0 && (
        <ul className="mt-4 space-y-2">
          {plan.checklist.map((step) => {
            const done = checked.includes(step.id);
            return (
              <li key={step.id}>
                <button
                  onClick={() => toggle(step.id)}
                  aria-pressed={done}
                  className="flex w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-left text-sm"
                >
                  <span
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
                      done ? "border-accent bg-accent text-accent-foreground" : "border-border"
                    }`}
                  >
                    {done && <Check className="h-3 w-3" />}
                  </span>
                  <span className={done ? "text-muted-foreground line-through" : ""}>
                    {step.label}
                  </span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {step.minutesBeforeLeave} min before {plan.leaveAt ? "leaving" : "joining"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
