import { CalendarDays, Coffee, ListTodo, ShieldCheck } from "lucide-react";

const SAMPLE = [
  {
    time: "9:00",
    title: "Team standup",
    note: "Fixed commitment — protected, the plan is built around it.",
    icon: CalendarDays,
  },
  {
    time: "9:30",
    title: "Finish the report draft",
    note: "Your first task, placed in the first free window. Flexible, movable with your OK.",
    icon: ListTodo,
  },
  {
    time: "12:30",
    title: "Lunch",
    note: "Protected in your working rhythm — never scheduled over.",
    icon: Coffee,
  },
  {
    time: "2:00",
    title: "School pickup",
    note: "Shared commitment — replanning and low-energy mode never move it.",
    icon: ShieldCheck,
  },
] as const;

/** Clearly-labelled sample so a new account sees the value before adding data. */
export function SampleDayPreview({ compact = false }: { compact?: boolean }) {
  return (
    <section
      aria-label="Sample day preview"
      className="rounded-3xl border border-dashed border-border bg-card/70 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-xl text-ink">What a synthesized day looks like</h3>
        <span className="rounded-full bg-secondary px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          Sample — not your data
        </span>
      </div>
      <ol className={`mt-4 space-y-3 ${compact ? "" : "sm:space-y-4"}`}>
        {SAMPLE.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.title} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-3">
              <time className="pt-2.5 text-right text-xs font-medium text-muted-foreground">
                {item.time}
              </time>
              <div className="rounded-2xl border border-border bg-card px-4 py-3">
                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Icon className="h-4 w-4 shrink-0 text-accent" /> {item.title}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.note}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-xs leading-5 text-muted-foreground">
        Connect a calendar or add one task and this becomes your real day — every block can explain
        why it sits where it does.
      </p>
    </section>
  );
}
