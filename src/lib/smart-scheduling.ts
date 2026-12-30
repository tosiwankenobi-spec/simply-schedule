/**
 * Smart Scheduling — pure, browser-safe logic.
 *
 * Works only on the events it is handed (the person's real schedule). No AI,
 * no sample data: an empty input produces an empty result.
 */

export const SMART_HORIZON_DAYS = 14;
/** Default length for an event with a missing or invalid end. */
export const SMART_DEFAULT_EVENT_MIN = 30;
/** Timed events this long are day markers (holidays, trips), not meetings. */
export const SMART_MARKER_MS = 20 * 60 * 60 * 1000;
/** Suggested starts land on quarter hours. */
export const SLOT_STEP_MS = 15 * 60 * 1000;
export const MAX_SUGGESTIONS = 3;

export type SmartEvent = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  is_all_day: boolean;
  /** True when the person declined the invitation in the source calendar. */
  declined: boolean;
};

export type Interval = { start: number; end: number };

export function smartInterval(
  event: Pick<SmartEvent, "starts_at" | "ends_at">,
  defaultMin = SMART_DEFAULT_EVENT_MIN,
): Interval | null {
  const start = Date.parse(event.starts_at);
  if (!Number.isFinite(start)) return null;
  const parsedEnd = event.ends_at ? Date.parse(event.ends_at) : Number.NaN;
  const end =
    Number.isFinite(parsedEnd) && parsedEnd > start
      ? parsedEnd
      : start + Math.max(5, defaultMin) * 60000;
  return { start, end };
}

/**
 * An event takes up real time on the timeline: timed, not declined, and not a
 * day-long marker. Cancelled events never reach this point — calendar sync
 * removes them from the schedule.
 */
export function occupiesTime(event: SmartEvent, defaultMin = SMART_DEFAULT_EVENT_MIN): boolean {
  if (event.is_all_day || event.declined) return false;
  const interval = smartInterval(event, defaultMin);
  if (!interval) return false;
  return interval.end - interval.start < SMART_MARKER_MS;
}

export type ConflictGroup = {
  /** Stable for a given set of events. */
  id: string;
  eventIds: string[];
  /** The stretch of time where at least two of the events overlap. */
  overlapStart: number;
  overlapEnd: number;
  /** Same title and same times: probably one event seen in two calendars. */
  likelyDuplicate: boolean;
};

function normalizeTitle(title: string) {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Groups timed events that overlap. Events that only touch (one ends exactly
 * when the next starts) do not conflict. Only groups still relevant in
 * [nowMs, horizonEndMs) are returned, earliest first.
 */
export function detectConflicts(
  events: readonly SmartEvent[],
  options: { nowMs: number; horizonEndMs: number; defaultMin?: number },
): ConflictGroup[] {
  const defaultMin = options.defaultMin ?? SMART_DEFAULT_EVENT_MIN;
  const timed = events
    .filter((event) => occupiesTime(event, defaultMin))
    .map((event) => ({ event, interval: smartInterval(event, defaultMin)! }))
    .filter(
      ({ interval }) => interval.end > options.nowMs && interval.start < options.horizonEndMs,
    )
    .sort(
      (a, b) =>
        a.interval.start - b.interval.start ||
        a.interval.end - b.interval.end ||
        a.event.id.localeCompare(b.event.id),
    );

  const groups: ConflictGroup[] = [];
  let cluster: typeof timed = [];
  let clusterEnd = Number.NEGATIVE_INFINITY;

  const flush = () => {
    if (cluster.length >= 2) {
      // Overlap window: from the second start to the last moment two events
      // are still both running.
      let overlapStart = Number.POSITIVE_INFINITY;
      let overlapEnd = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < cluster.length; i++) {
        for (let j = i + 1; j < cluster.length; j++) {
          const a = cluster[i]!.interval;
          const b = cluster[j]!.interval;
          const start = Math.max(a.start, b.start);
          const end = Math.min(a.end, b.end);
          if (start < end) {
            overlapStart = Math.min(overlapStart, start);
            overlapEnd = Math.max(overlapEnd, end);
          }
        }
      }
      const first = cluster[0]!;
      const likelyDuplicate = cluster.every(
        ({ event, interval }) =>
          interval.start === first.interval.start &&
          interval.end === first.interval.end &&
          normalizeTitle(event.title) === normalizeTitle(first.event.title),
      );
      const eventIds = cluster.map(({ event }) => event.id);
      groups.push({
        id: [...eventIds].sort().join("+"),
        eventIds,
        overlapStart,
        overlapEnd,
        likelyDuplicate,
      });
    }
    cluster = [];
    clusterEnd = Number.NEGATIVE_INFINITY;
  };

  for (const item of timed) {
    if (cluster.length > 0 && item.interval.start >= clusterEnd) flush();
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.interval.end);
  }
  flush();
  return groups;
}

export type SlotSuggestion = { startsAt: string; endsAt: string };

/**
 * The next free slots of exactly `durationMs`, taken in time order from the
 * free windows it is given. Those windows already exclude everything else on
 * the schedule and sit inside working hours, so a returned slot is genuinely
 * free. Starts are rounded up to the quarter hour and never before `fromMs`.
 */
export function findFreeSlots(input: {
  durationMs: number;
  fromMs: number;
  gaps: readonly Interval[];
  limit?: number;
}): SlotSuggestion[] {
  const limit = input.limit ?? MAX_SUGGESTIONS;
  const duration = input.durationMs;
  if (!(duration > 0) || limit <= 0) return [];

  const out: SlotSuggestion[] = [];
  const seen = new Set<number>();
  const gaps = [...input.gaps].sort((a, b) => a.start - b.start);

  for (const gap of gaps) {
    if (out.length >= limit) break;
    let start = Math.ceil(Math.max(gap.start, input.fromMs) / SLOT_STEP_MS) * SLOT_STEP_MS;
    // At most two choices from one free window, so the options span more
    // than a single stretch of the day.
    for (let taken = 0; taken < 2 && out.length < limit; taken++) {
      if (start + duration > gap.end) break;
      if (!seen.has(start)) {
        seen.add(start);
        out.push({
          startsAt: new Date(start).toISOString(),
          endsAt: new Date(start + duration).toISOString(),
        });
      }
      start = Math.ceil((start + duration) / SLOT_STEP_MS) * SLOT_STEP_MS;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Where an event lives, and whether Chronos-V can move it there        */
/* ------------------------------------------------------------------ */

export type MoveTarget = "chronos" | "google_calendar" | "microsoft_outlook" | "unmovable";

export type MoveClassification = {
  target: MoveTarget;
  /** Plain-language reason when the event cannot be moved from Chronos-V. */
  reason: string | null;
};

export type MovableRow = {
  is_all_day: boolean;
  provider: string | null;
  source: string;
  calendar_event_id: string | null;
  /** False when the source calendar is known to be read-only. */
  calendarEditable?: boolean;
};

export function classifyMove(row: MovableRow): MoveClassification {
  if (row.is_all_day) {
    return { target: "unmovable", reason: "All-day events are not rescheduled here." };
  }
  if (row.source === "calendar_import") {
    return {
      target: "unmovable",
      reason:
        row.provider === "device_calendar"
          ? "This came from your phone's calendar. Move it there, then import again."
          : "This came from an imported calendar file. Move it in the original calendar, then import again.",
    };
  }
  if (row.provider === "device_calendar") {
    return {
      target: "unmovable",
      reason: "This lives in your phone's calendar. Move it there, then import again.",
    };
  }
  if (row.provider === "microsoft_outlook" && row.calendar_event_id) {
    if (row.calendarEditable === false) {
      return {
        target: "unmovable",
        reason: "This Outlook calendar is read-only, so Chronos-V can't move the event.",
      };
    }
    return { target: "microsoft_outlook", reason: null };
  }
  if (row.calendar_event_id && (row.provider === null || row.provider === "google_calendar")) {
    return { target: "google_calendar", reason: null };
  }
  return { target: "chronos", reason: null };
}

export function sourceLabel(row: {
  provider: string | null;
  source: string;
  calendar_event_id: string | null;
  calendar_id: string | null;
  calendarName?: string | null;
  routineCategory?: string | null;
}): string {
  if (row.source === "calendar_import") {
    const base = row.provider === "device_calendar" ? "Phone calendar" : "Outlook file import";
    return row.calendarName ? `${base} · ${row.calendarName}` : base;
  }
  if (row.provider === "device_calendar") {
    return row.calendarName ? `Phone calendar · ${row.calendarName}` : "Phone calendar";
  }
  if (row.provider === "microsoft_outlook" && row.calendar_event_id) {
    return row.calendarName ? `Outlook · ${row.calendarName}` : "Outlook";
  }
  if (row.calendar_event_id) {
    const named = row.calendar_id && row.calendar_id !== "primary" ? row.calendar_id : null;
    return named ? `Google Calendar · ${named}` : "Google Calendar";
  }
  switch (row.source) {
    case "routine":
      return row.routineCategory === "birthday" ? "Chronos-V · Birthday" : "Chronos-V · Routine";
    case "gmail":
      return "Chronos-V · From Gmail";
    case "task":
      return "Chronos-V · Task block";
    case "quick_add":
      return "Chronos-V · Quick add";
    case "ai":
      return "Chronos-V · AI planner";
    default:
      return "Chronos-V · Added by you";
  }
}

/* ------------------------------------------------------------------ */
/* Result shape shared by the server function and the screen            */
/* ------------------------------------------------------------------ */

export type SmartConflictEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  durationMin: number;
  sourceLabel: string;
  movable: boolean;
  unmovableReason: string | null;
  suggestions: SlotSuggestion[];
};

export type SmartConflict = {
  id: string;
  overlapStart: string;
  overlapEnd: string;
  likelyDuplicate: boolean;
  events: SmartConflictEvent[];
};

export type SmartSchedule = {
  timeZone: string;
  horizonDays: number;
  /** Timed events checked in the window. */
  eventsChecked: number;
  conflicts: SmartConflict[];
  /** True when more conflicts exist than are listed. */
  truncated: boolean;
  workHours: { start: string; end: string; profile: string };
  connections: { google: boolean; outlook: boolean; imported: boolean };
};

export type RescheduleResult = {
  ok: boolean;
  /** Where the change was (or was not) made, for the message. */
  target: MoveTarget;
  message: string;
  /** Present on success so the screen can offer Undo. */
  previous?: { startsAt: string; endsAt: string };
};
