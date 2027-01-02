/**
 * All-day ("date-only") events.
 *
 * An all-day event belongs to a calendar date, not to an instant. Every screen
 * must read its date through these helpers and never through
 * `new Date(starts_at)`, which would slide it into the previous evening for
 * anyone west of UTC.
 *
 * Two stored shapes exist and both are understood here:
 *  - Google / Outlook date-only events: UTC midnight of the date (the date is
 *    the first ten characters of the stored value).
 *  - Routines, phone calendars and file imports: midnight in the event's own
 *    time zone.
 */

const DAY_MS = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export type DayEvent = {
  starts_at: string;
  ends_at: string | null;
  is_all_day?: boolean | null;
  timezone?: string | null;
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Calendar date of a Date on the viewer's own clock, as YYYY-MM-DD. */
export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dateKeyInZone(ms: number, zone: string | null | undefined): string | null {
  if (!zone || zone === "UTC") return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(ms));
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const key = `${get("year")}-${get("month")}-${get("day")}`;
    return DATE_ONLY.test(key) ? key : null;
  } catch {
    return null;
  }
}

function keyAt(ms: number, utcShape: boolean, zone: string | null | undefined): string {
  if (utcShape) return new Date(ms).toISOString().slice(0, 10);
  return dateKeyInZone(ms, zone) ?? localDateKey(new Date(ms));
}

/** Pure calendar arithmetic on a YYYY-MM-DD string. */
export function addDaysToKey(key: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Midnight of a YYYY-MM-DD date on the viewer's own clock. */
export function dayFromKey(key: string): Date {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** The calendar date an all-day event starts on. */
export function allDayDateKey(startsAt: string, timezone?: string | null): string {
  const ms = Date.parse(startsAt);
  if (!Number.isFinite(ms)) return "";
  return keyAt(ms, ms % DAY_MS === 0, timezone);
}

/** The last calendar date an all-day event covers (same as the start for one day). */
export function allDayLastDateKey(e: DayEvent): string {
  const startMs = Date.parse(e.starts_at);
  const first = allDayDateKey(e.starts_at, e.timezone);
  const endMs = e.ends_at ? Date.parse(e.ends_at) : NaN;
  if (!Number.isFinite(endMs) || endMs <= startMs) return first;
  const last = keyAt(endMs - 1, startMs % DAY_MS === 0, e.timezone);
  return last < first ? first : last;
}

/** The calendar date an event is listed under on the viewer's screen. */
export function eventDayKey(e: DayEvent): string {
  return e.is_all_day
    ? allDayDateKey(e.starts_at, e.timezone)
    : localDateKey(new Date(e.starts_at));
}

/** Start to show and sort by: the event's own date for all-day, the real instant otherwise. */
export function displayStart(e: DayEvent): Date {
  return e.is_all_day ? dayFromKey(allDayDateKey(e.starts_at, e.timezone)) : new Date(e.starts_at);
}

/** End to compare against "now"; null for a timed event with no end. */
export function displayEnd(e: DayEvent): Date | null {
  if (e.is_all_day) return dayFromKey(addDaysToKey(allDayLastDateKey(e), 1));
  return e.ends_at ? new Date(e.ends_at) : null;
}

/** True when the event appears on the given calendar date. */
export function occursOnDay(e: DayEvent, dayKey: string): boolean {
  if (!e.is_all_day) return eventDayKey(e) === dayKey;
  return allDayDateKey(e.starts_at, e.timezone) <= dayKey && dayKey <= allDayLastDateKey(e);
}

/** Day by day, all-day items first, then by clock time. */
export function compareForDisplay(a: DayEvent, b: DayEvent): number {
  const ka = eventDayKey(a);
  const kb = eventDayKey(b);
  if (ka !== kb) return ka < kb ? -1 : 1;
  if (Boolean(a.is_all_day) !== Boolean(b.is_all_day)) return a.is_all_day ? -1 : 1;
  return Date.parse(a.starts_at) - Date.parse(b.starts_at);
}

/** "All day" for date-only events, otherwise the formatted clock range. */
export function timeRangeLabel(e: DayEvent, formatTime: (d: Date) => string): string {
  if (e.is_all_day) return "All day";
  const end = displayEnd(e);
  return `${formatTime(displayStart(e))}${end ? ` – ${formatTime(end)}` : ""}`;
}

/* ------------------------------------------------------------------ */
/* Google Calendar                                                     */
/* ------------------------------------------------------------------ */

type GoogleTime = { dateTime?: string | null; date?: string | null } | undefined;

/**
 * Stored times for one Google event. A date-only event keeps its date exactly
 * as Google sent it (end date stays exclusive) and is flagged all-day.
 */
export function googleEventTimes(
  start: GoogleTime,
  end: GoogleTime,
): { starts_at: string; ends_at: string | null; is_all_day: boolean } | null {
  if (!start?.dateTime && start?.date) {
    if (!DATE_ONLY.test(start.date)) return null;
    const endDate =
      end?.date && DATE_ONLY.test(end.date) && end.date > start.date
        ? end.date
        : addDaysToKey(start.date, 1);
    return {
      starts_at: `${start.date}T00:00:00.000Z`,
      ends_at: `${endDate}T00:00:00.000Z`,
      is_all_day: true,
    };
  }
  const startsRaw = start?.dateTime;
  if (!startsRaw) return null;
  const starts = new Date(startsRaw);
  if (Number.isNaN(starts.getTime())) return null;
  const ends = end?.dateTime ? new Date(end.dateTime) : null;
  return {
    starts_at: starts.toISOString(),
    ends_at: ends && !Number.isNaN(ends.getTime()) ? ends.toISOString() : null,
    is_all_day: false,
  };
}

/** Start/end to send to Google; all-day rows go back as dates, never as clock times. */
export function googleTimePayload(
  row: DayEvent,
  opts: { patch?: boolean } = {},
): { start: Record<string, string | null>; end: Record<string, string | null> } {
  if (row.is_all_day) {
    const first = allDayDateKey(row.starts_at, row.timezone);
    const endExclusive = addDaysToKey(allDayLastDateKey(row), 1);
    // On an update, clear any clock time the event had before.
    const clear: Record<string, string | null> = opts.patch ? { dateTime: null } : {};
    return { start: { date: first, ...clear }, end: { date: endExclusive, ...clear } };
  }
  const start = new Date(row.starts_at);
  const end = row.ends_at ? new Date(row.ends_at) : new Date(start.getTime() + 30 * 60000);
  return { start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() } };
}
