/**
 * Focus execution mode: one thing at a time. Picks the next task that fits
 * the free gap before the next commitment, and shapes a focus/break rhythm.
 * Pure helpers — the page owns the timer and the writes.
 */

export type FocusTask = {
  id: string;
  title: string;
  estimated_min: number;
  priority: number;
  energy: string;
  deadline: string | null;
  status: string;
};

export type FocusEvent = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  is_all_day: boolean;
};

export type FocusPick = {
  task: FocusTask;
  /** Minutes free before the next commitment (null = open-ended). */
  gapMinutes: number | null;
  nextEvent: FocusEvent | null;
  reason: string;
};

export function nextCommitment(events: FocusEvent[], nowMs: number): FocusEvent | null {
  return (
    events
      .filter((e) => !e.is_all_day && Date.parse(e.starts_at) > nowMs)
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0] ?? null
  );
}

export function currentCommitment(events: FocusEvent[], nowMs: number): FocusEvent | null {
  return (
    events.find((e) => {
      if (e.is_all_day) return false;
      const start = Date.parse(e.starts_at);
      const end = e.ends_at ? Date.parse(e.ends_at) : start + 60 * 60000;
      return nowMs >= start && nowMs < end;
    }) ?? null
  );
}

function score(task: FocusTask, gapMinutes: number | null, nowMs: number): number {
  let value = (4 - Math.min(3, Math.max(1, task.priority))) * 100;
  if (task.deadline) {
    const days = (Date.parse(`${task.deadline}T23:59:59`) - nowMs) / 86400000;
    if (days < 0) value += 300;
    else if (days <= 1) value += 200;
    else if (days <= 3) value += 100;
  }
  if (gapMinutes !== null) {
    // Prefer tasks that fit the gap with a little room to breathe.
    if (task.estimated_min <= gapMinutes - 5) value += 150;
    else if (task.estimated_min <= gapMinutes) value += 60;
    else value -= 400;
  }
  // Short wins first when everything else is equal.
  value -= Math.min(60, task.estimated_min / 4);
  return value;
}

export function pickFocusTask(
  tasks: FocusTask[],
  events: FocusEvent[],
  nowMs: number,
  excludeIds: string[] = [],
): FocusPick | null {
  const next = nextCommitment(events, nowMs);
  const gapMinutes = next ? Math.floor((Date.parse(next.starts_at) - nowMs) / 60000) : null;
  const candidates = tasks.filter(
    (t) => t.status !== "done" && !excludeIds.includes(t.id),
  );
  if (candidates.length === 0) return null;
  const ranked = [...candidates].sort(
    (a, b) => score(b, gapMinutes, nowMs) - score(a, gapMinutes, nowMs),
  );
  const task = ranked[0]!;
  const reason =
    gapMinutes !== null && task.estimated_min <= gapMinutes
      ? `Fits the ${gapMinutes} min before ${next!.title}.`
      : task.deadline
        ? `Highest priority with a deadline (${task.deadline}).`
        : "Highest priority open task.";
  return { task, gapMinutes, nextEvent: next, reason };
}

export type FocusSegment = { kind: "focus" | "break"; minutes: number; label: string };

/** A humane rhythm for a task: focus blocks of at most 25 min, 5 min breaks. */
export function focusSegments(estimatedMin: number): FocusSegment[] {
  const total = Math.max(5, Math.round(estimatedMin) || 25);
  const segments: FocusSegment[] = [];
  let remaining = total;
  let block = 1;
  while (remaining > 0) {
    const minutes = Math.min(25, remaining);
    segments.push({ kind: "focus", minutes, label: `Focus ${block}` });
    remaining -= minutes;
    if (remaining > 0) segments.push({ kind: "break", minutes: 5, label: "Break — stand, water, look away" });
    block++;
  }
  return segments;
}

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${m}:${String(rest).padStart(2, "0")}`;
}
