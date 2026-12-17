import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { BatteryLow, Check, MoveRight, RotateCcw, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { applyDayReplan, previewLowEnergyDay, undoPlanRun } from "@/lib/replan.functions";
import { planHistoryKey } from "@/components/PlanHistory";

function timeLabel(value: string) {
  return format(new Date(value), "h:mm a");
}

/**
 * One tap to a smaller day. The preview is read-only: essentials kept,
 * postponable blocks proposed for tomorrow, and nothing moves until the
 * person confirms. Applying reuses the signed replan path, so undo works
 * exactly like any other plan.
 */
export function LowEnergyDay() {
  const queryClient = useQueryClient();
  const date = format(new Date(), "yyyy-MM-dd");
  const timezoneOffsetMinutes = new Date().getTimezoneOffset();
  const [open, setOpen] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [lastRunId, setLastRunId] = useState<string | null>(null);

  const preview = useQuery({
    queryKey: ["low-energy-preview", date, timezoneOffsetMinutes],
    queryFn: () => previewLowEnergyDay({ data: { date, timezoneOffsetMinutes } }),
    enabled: open,
    staleTime: 0,
  });
  const result = preview.data;

  useEffect(() => {
    setExcluded([]);
  }, [result?.generatedAt]);

  const selectedMoves = useMemo(
    () => (result?.moves ?? []).filter((move) => !excluded.includes(move.appointmentId)),
    [result?.moves, excluded],
  );
  const reclaimed = selectedMoves.reduce(
    (sum, move) =>
      sum + Math.round((Date.parse(move.fromEnd) - Date.parse(move.fromStart)) / 60_000),
    0,
  );

  const refreshSchedule = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["appointments"] }),
      queryClient.invalidateQueries({ queryKey: ["day-replan-preview"] }),
      queryClient.invalidateQueries({ queryKey: ["low-energy-preview"] }),
      queryClient.invalidateQueries({ queryKey: ["morning-plan"] }),
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["now-recommendation"] }),
      queryClient.invalidateQueries({ queryKey: planHistoryKey }),
    ]);

  const apply = useMutation({
    mutationFn: () => {
      if (!result) throw new Error("Preview your smaller day again before confirming.");
      if (!selectedMoves.length) throw new Error("Select at least one block to postpone.");
      return applyDayReplan({
        data: {
          date,
          timezoneOffsetMinutes,
          previewId: result.previewId,
          signature: result.signature,
          generatedAt: result.generatedAt,
          moves: result.moves,
          approvedIds: selectedMoves.map((move) => move.appointmentId),
        },
      });
    },
    onSuccess: async ({ moved, planRunId, repeated }) => {
      setLastRunId(planRunId);
      toast.success(
        repeated
          ? "That smaller day was already applied — nothing moved twice."
          : `Postponed ${moved} block${moved === 1 ? "" : "s"} to tomorrow. Rest well.`,
      );
      setOpen(false);
      await refreshSchedule();
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : "Nothing was changed. Please try again.",
      ),
  });

  const undo = useMutation({
    mutationFn: (planRunId: string) => undoPlanRun({ data: { planRunId } }),
    onSuccess: async ({ restored, skipped, repeated }) => {
      setLastRunId(null);
      toast.success(
        repeated
          ? "That plan had already been undone."
          : skipped > 0
            ? `Put back ${restored} block${restored === 1 ? "" : "s"} · ${skipped} left alone`
            : `Put back ${restored} block${restored === 1 ? "" : "s"}`,
      );
      await refreshSchedule();
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "That plan could not be undone."),
  });

  const busy = preview.isFetching || apply.isPending || undo.isPending;

  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-serif text-lg text-foreground">
            <BatteryLow className="h-4 w-4 text-accent" /> Low-energy day
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Sick, overwhelmed, or an emergency? See the smallest honest version of today —
            essentials kept, the rest proposed for tomorrow. Nothing moves without your OK.
          </p>
        </div>
        {!open && (
          <Button
            variant="outline"
            size="sm"
            className="min-h-10 shrink-0"
            disabled={busy}
            onClick={() => setOpen(true)}
          >
            <BatteryLow className="mr-1.5 h-4 w-4" /> Make today smaller
          </Button>
        )}
      </div>

      {open && preview.isLoading && (
        <div className="h-24 animate-pulse border-t border-border bg-secondary/30" />
      )}
      {open && preview.isError && (
        <div className="border-t border-border px-4 py-4 text-sm sm:px-5">
          <p className="text-destructive">Chronos-V couldn't preview a smaller day.</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            disabled={busy}
            onClick={() => preview.refetch()}
          >
            Try again
          </Button>
        </div>
      )}

      {open && result && (
        <div className="border-t border-border px-4 py-4 sm:px-5" aria-live="polite">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div>
              <p className="text-sm font-medium text-foreground">
                {result.moves.length === 0
                  ? "Today is already down to essentials"
                  : `Postpone ${result.moves.length} block${result.moves.length === 1 ? "" : "s"}, reclaim about ${result.reclaimedMinutes}m`}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Preview only — nothing has moved. Untick anything you want to keep today.
              </p>
            </div>
          </div>

          {result.kept.length > 0 && (
            <div className="mt-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Essentials kept today
              </p>
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
                {result.kept.map((item) => (
                  <li key={item.id} className="flex items-start gap-3 px-3 py-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">{item.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {item.isAllDay ? "All day" : timeLabel(item.startsAt)} · {item.reason}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.moves.length > 0 && (
            <div className="mt-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Proposed for tomorrow
              </p>
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
                {result.moves.map((move) => {
                  const included = !excluded.includes(move.appointmentId);
                  return (
                    <li key={move.appointmentId} className="flex items-start gap-3 px-3 py-3">
                      <Checkbox
                        id={`low-energy-${move.appointmentId}`}
                        className="mt-0.5"
                        checked={included}
                        onCheckedChange={(checked) =>
                          setExcluded((current) =>
                            checked === true
                              ? current.filter((id) => id !== move.appointmentId)
                              : [...current, move.appointmentId],
                          )
                        }
                      />
                      <label
                        htmlFor={`low-energy-${move.appointmentId}`}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="block truncate text-sm text-foreground">{move.title}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <span>Today {timeLabel(move.fromStart)}</span>
                          <MoveRight className="h-3.5 w-3.5 text-accent" />
                          <span className="font-medium text-foreground">
                            Tomorrow {timeLabel(move.toStart)}–{timeLabel(move.toEnd)}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {result.staying.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
              {result.staying.map((item) => (
                <li key={item.id}>
                  <span className="text-foreground">{item.title}</span> — {item.reason}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            {result.moves.length > 0 && (
              <Button
                className="min-h-11 w-full bg-foreground text-background hover:bg-foreground/90 sm:w-auto"
                disabled={busy || selectedMoves.length === 0}
                onClick={() => apply.mutate()}
              >
                {apply.isPending
                  ? "Postponing…"
                  : selectedMoves.length === 0
                    ? "Select a block to postpone"
                    : `Confirm smaller day · reclaim ${reclaimed}m`}
              </Button>
            )}
            <Button
              variant="ghost"
              className="min-h-11 w-full sm:w-auto"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              <X className="mr-1.5 h-4 w-4" /> Keep today as is
            </Button>
          </div>
          {apply.isError && (
            <p className="mt-3 text-xs text-destructive">
              Nothing was changed. Preview again for fresh times.
            </p>
          )}
        </div>
      )}

      {lastRunId && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/20 px-4 py-3 sm:px-5">
          <p className="text-xs text-muted-foreground">Feeling better? Bring the blocks back.</p>
          <Button
            variant="outline"
            size="sm"
            disabled={undo.isPending}
            onClick={() => undo.mutate(lastRunId)}
          >
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            {undo.isPending ? "Undoing…" : "Undo smaller day"}
          </Button>
        </div>
      )}
    </section>
  );
}
