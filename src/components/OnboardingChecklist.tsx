import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, CheckCircle2, Circle, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { getOnboardingChecklist, updateOnboardingChecklist } from "@/lib/onboarding.functions";
import type { OnboardingItemId } from "@/lib/onboarding";

const TARGETS: Record<OnboardingItemId, { to: "/setup/sync" | "/planner/preferences" | "/settings"; hash?: string }> = {
  calendar: { to: "/setup/sync" },
  hours: { to: "/planner/preferences" },
  booking: { to: "/settings", hash: "booking-links" },
};

/**
 * Getting-started checklist. Items tick themselves from real data; the card
 * can be hidden, and it never comes back once finished or hidden.
 */
export function OnboardingChecklist() {
  const qc = useQueryClient();
  const load = useServerFn(getOnboardingChecklist);
  const update = useServerFn(updateOnboardingChecklist);
  const { data } = useQuery({
    queryKey: ["onboarding-checklist"],
    queryFn: () => load(),
    refetchOnWindowFocus: true,
  });
  const close = useMutation({
    mutationFn: (action: "dismiss" | "complete") => update({ data: { action } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["onboarding-checklist"] }),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Couldn't save that."),
  });

  if (!data?.visible) return null;
  const percent = Math.round((data.completed / data.total) * 100);

  return (
    <section
      aria-labelledby="onboarding-title"
      data-onboarding={data.finished ? "finished" : "in-progress"}
      className="mt-6 rounded-2xl border border-border bg-card/90 p-5 shadow-[0_18px_45px_rgba(0,46,40,0.04)] sm:p-6"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
            Getting started
          </p>
          <h2 id="onboarding-title" className="mt-1 font-serif text-2xl">
            {data.finished ? "You're all set." : "Three steps to a working schedule"}
          </h2>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground"
          disabled={close.isPending}
          onClick={() => close.mutate(data.finished ? "complete" : "dismiss")}
          aria-label={data.finished ? "Close the getting-started checklist" : "Hide the getting-started checklist"}
        >
          <X className="mr-1 h-4 w-4" aria-hidden /> {data.finished ? "Close" : "Hide"}
        </Button>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <Progress value={percent} aria-label="Getting-started progress" className="h-2 flex-1" />
        <span className="shrink-0 text-xs font-medium text-muted-foreground">
          {data.completed} of {data.total} done
        </span>
      </div>

      <ul className="mt-4 space-y-2">
        {data.items.map((item) => {
          const target = TARGETS[item.id];
          return (
            <li
              key={item.id}
              data-onboarding-item={item.id}
              data-done={item.done ? "true" : "false"}
              className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-xl border border-border px-3 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center"
            >
              {item.done ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 text-accent sm:mt-0" aria-hidden />
              ) : (
                <Circle className="mt-0.5 h-5 w-5 text-muted-foreground/60 sm:mt-0" aria-hidden />
              )}
              <div className="min-w-0">
                <p className={`text-sm font-medium ${item.done ? "text-muted-foreground line-through" : ""}`}>
                  {item.title}
                  <span className="sr-only">{item.done ? " — done" : " — not done yet"}</span>
                </p>
                {!item.done ? (
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{item.description}</p>
                ) : null}
              </div>
              {!item.done ? (
                <Button asChild size="sm" variant="outline" className="col-start-2 justify-self-start sm:col-start-3">
                  <Link to={target.to} {...(target.hash ? { hash: target.hash } : {})}>
                    {item.cta} <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden />
                  </Link>
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
