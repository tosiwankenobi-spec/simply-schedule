import { useState } from "react";
import { ChevronDown, HelpCircle } from "lucide-react";
import {
  explainPlanItem,
  type ExplainableEvent,
  type ExplainableTask,
} from "@/lib/plan-explanation";

/** Tap-to-expand "Why this plan?" for one timeline block. */
export function PlanItemWhy({
  event,
  task,
  previous,
  next,
  today,
}: {
  event: ExplainableEvent;
  task?: ExplainableTask | null;
  previous?: ExplainableEvent | null;
  next?: ExplainableEvent | null;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const explanation = explainPlanItem({ event, task, previous, next, today });
  const panelId = `why-${event.id}`;

  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent"
      >
        <HelpCircle className="h-3.5 w-3.5" />
        Why this plan?
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          id={panelId}
          className="mt-2 space-y-3 rounded-xl border border-border bg-secondary/30 px-3.5 py-3 text-sm"
        >
          <p className="font-medium text-foreground">{explanation.headline}</p>
          <WhySection title="Why it sits here" lines={explanation.reasons} />
          {explanation.constraints.length > 0 && (
            <WhySection title="Constraints respected" lines={explanation.constraints} />
          )}
          <WhySection title="If it moved" lines={explanation.ifMoved} />
        </div>
      )}
    </div>
  );
}

function WhySection({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        {title}
      </p>
      <ul className="mt-1 space-y-1 text-muted-foreground">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}
