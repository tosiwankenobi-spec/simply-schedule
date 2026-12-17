/**
 * "Why this plan?" explanations for a single scheduled block.
 *
 * Every line is derived from data Chronos-V already holds — the block's
 * source, commitment type, duration, neighbouring blocks, and (for task
 * blocks) the task's priority, deadline, energy and estimate. Nothing here
 * invents an AI rationale: when the original placement reason is not stored,
 * the explanation says what constrained the block instead of guessing.
 */

export type ExplainableEvent = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  duration_min: number;
  is_all_day: boolean;
  commitment_type: "fixed" | "flexible";
  source: string;
  source_label: string;
  location: string | null;
  is_household_shared: boolean;
  shared_by_name: string | null;
};

export type ExplainableTask = {
  title: string;
  estimated_min: number;
  priority: number;
  energy: string;
  deadline: string | null;
  status: string;
};

export type PlanExplanation = {
  headline: string;
  /** Why the block sits where it does, from stored facts only. */
  reasons: string[];
  /** Constraints the planner had to respect around this block. */
  constraints: string[];
  /** What would change if the block moved. */
  ifMoved: string[];
  movable: boolean;
};

const PRIORITY_WORD: Record<number, string> = { 1: "high", 2: "normal", 3: "low" };

function minutesBetween(aMs: number, bMs: number) {
  return Math.round((bMs - aMs) / 60_000);
}

function durationLabel(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

export function explainPlanItem({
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
  /** Local yyyy-MM-dd, for deadline wording. */
  today: string;
}): PlanExplanation {
  const startMs = Date.parse(event.starts_at);
  const endMs = event.ends_at
    ? Date.parse(event.ends_at)
    : startMs + Math.max(0, event.duration_min) * 60_000;
  const movable =
    event.commitment_type === "flexible" && !event.is_all_day && !event.is_household_shared;
  const isTaskBlock = event.source === "task" || Boolean(task);

  const reasons: string[] = [];
  const constraints: string[] = [];
  const ifMoved: string[] = [];

  if (event.is_all_day) {
    reasons.push("All-day marker — it frames the day without taking a timed slot.");
  } else if (isTaskBlock && task) {
    reasons.push(
      `Task block sized to its ${durationLabel(task.estimated_min)} estimate` +
        (task.energy && task.energy !== "any" ? `, marked ${task.energy}-energy work.` : "."),
    );
    reasons.push(
      task.deadline
        ? task.deadline < today
          ? `Its deadline (${task.deadline}) has passed, so it is scheduled as early as the day allows.`
          : task.deadline === today
            ? "It is due today, so it is placed inside today's plan rather than deferred."
            : `Deadline ${task.deadline} — placed ahead of it with ${PRIORITY_WORD[task.priority] ?? "normal"} priority.`
        : `No deadline set; placed by ${PRIORITY_WORD[task.priority] ?? "normal"} priority into a free window.`,
    );
  } else if (isTaskBlock) {
    reasons.push("Flexible task block placed into a free window in your working hours.");
  } else {
    reasons.push(
      `Comes from ${event.source_label || "your calendar"} at the time set there — Chronos-V plans around it, it does not choose this time.`,
    );
  }

  if (event.is_household_shared) {
    constraints.push(
      event.shared_by_name
        ? `Shared household commitment from ${event.shared_by_name} — protected from automatic moves.`
        : "Shared household commitment — protected from automatic moves.",
    );
  }
  if (!movable && !event.is_all_day) {
    constraints.push("Fixed commitment: replanning and low-energy mode will never move it.");
  }
  if (movable) {
    constraints.push("Flexible block: it may move, but only with your approval in a preview.");
  }
  if (event.location) {
    constraints.push(
      `Location set (${event.location}) — travel and preparation time around it stays protected.`,
    );
  }
  if (previous && !previous.is_all_day) {
    const prevEnd = previous.ends_at
      ? Date.parse(previous.ends_at)
      : Date.parse(previous.starts_at) + previous.duration_min * 60_000;
    const gap = minutesBetween(prevEnd, startMs);
    if (gap < 0) constraints.push(`Overlaps “${previous.title}” — one of them needs a new time.`);
    else if (gap === 0)
      constraints.push(`Starts right after “${previous.title}” — no buffer between them.`);
    else constraints.push(`${durationLabel(gap)} of open time after “${previous.title}”.`);
  }
  if (next && !next.is_all_day) {
    const gap = minutesBetween(endMs, Date.parse(next.starts_at));
    if (gap < 0) constraints.push(`Runs into “${next.title}” — one of them needs a new time.`);
    else if (gap === 0)
      constraints.push(`Ends as “${next.title}” begins — no buffer between them.`);
    else constraints.push(`${durationLabel(gap)} of open time before “${next.title}”.`);
  }

  if (movable) {
    ifMoved.push(
      `Moving it frees ${durationLabel(Math.max(0, minutesBetween(startMs, endMs)))} here and needs an equally long free window elsewhere — fixed commitments will not shift to make room.`,
    );
    if (task?.deadline) {
      ifMoved.push(
        task.deadline <= today
          ? `Moving it later risks its ${task.deadline} deadline; Chronos-V will refuse a move past the deadline.`
          : `It can move anywhere before its ${task.deadline} deadline without breaking that commitment.`,
      );
    } else {
      ifMoved.push("With no deadline, it is a safe candidate to postpone on a low-energy day.");
    }
  } else if (event.is_all_day) {
    ifMoved.push(
      "Moving the date changes which day it frames; timed blocks that day are unaffected.",
    );
  } else {
    ifMoved.push(
      "Chronos-V will not move this. If you move it in its source calendar, flexible blocks around it can be replanned around the new time — with a preview first.",
    );
  }

  return {
    headline: movable
      ? "Flexible — placed to fit, movable with your OK"
      : event.is_all_day
        ? "All-day — frames the day"
        : "Protected — the plan is built around it",
    reasons,
    constraints,
    ifMoved,
    movable,
  };
}
