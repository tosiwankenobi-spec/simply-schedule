import { computeGaps, rankTasks, type Prefs, type TaskRow } from "./tasks.server";
import {
  localTimeMs,
  type ReplanAppointment,
  type ReplanBusyInterval,
  type ReplanMove,
} from "./replan-day";

/**
 * Low-energy / emergency day preview.
 *
 * One tap proposes the smallest honest version of today: fixed, shared and
 * all-day commitments stay, high-priority and due-soon task blocks stay, and
 * the remaining flexible task blocks are proposed for tomorrow's free
 * windows. This only builds a preview — applying it goes through the same
 * signed-proposal + database revalidation + undo path as day replanning, so
 * nothing ever moves silently.
 */

export type KeptItem = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  isAllDay: boolean;
  reason: string;
};

export type LowEnergyPreview = {
  date: string;
  tomorrow: string;
  previewId: string;
  signature: string;
  generatedAt: string;
  /** Essentials that stay exactly where they are. */
  kept: KeptItem[];
  /** Flexible blocks proposed for tomorrow; approve a subset or none. */
  moves: ReplanMove[];
  /** Flexible blocks that could not be postponed safely and stay today. */
  staying: KeptItem[];
  /** Minutes handed back today if every proposed move is approved. */
  reclaimedMinutes: number;
};

export type TodayEvent = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  is_all_day: boolean;
  commitment_type: string;
  source: string;
  is_household_shared?: boolean;
};

const MINUTE = 60_000;
const MAX_MOVES = 20;

function endMs(startsAt: string, endsAt: string | null, fallbackMinutes: number) {
  const start = Date.parse(startsAt);
  const end = endsAt ? Date.parse(endsAt) : Number.NaN;
  return Number.isFinite(end) && end > start ? end : start + fallbackMinutes * MINUTE;
}

export function nextDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return next.toISOString().slice(0, 10);
}

function essentialReason(task: TaskRow, date: string, tomorrow: string): string | null {
  if (task.deadline && task.deadline <= date) return `Due ${task.deadline} — kept today.`;
  if (task.deadline === tomorrow) return "Due tomorrow — kept today so tomorrow stays possible.";
  if (task.priority === 1) return "High priority — kept as an essential.";
  return null;
}

export function buildLowEnergyPreview({
  date,
  previewId,
  nowMs,
  timezoneOffsetMinutes,
  tomorrowPrefs,
  tasks,
  appointments,
  todayEvents,
  tomorrowBusy,
}: {
  date: string;
  previewId: string;
  nowMs: number;
  timezoneOffsetMinutes: number;
  tomorrowPrefs: Prefs;
  tasks: TaskRow[];
  /** Today's own appointments (task blocks carry version stamps for apply). */
  appointments: ReplanAppointment[];
  /** Unified schedule for today, for the kept-essentials list. */
  todayEvents: TodayEvent[];
  /** Tomorrow's protected intervals, expanded for travel/preparation. */
  tomorrowBusy: ReplanBusyInterval[];
}): LowEnergyPreview {
  const tomorrow = nextDate(date);
  const tasksByAppointment = new Map(
    tasks
      .filter((task) => task.scheduled_appointment_id)
      .map((task) => [task.scheduled_appointment_id as string, task]),
  );

  const flexible = appointments.flatMap((appointment) => {
    const task = tasksByAppointment.get(appointment.id);
    const movable = appointment.source === "task" && appointment.commitment_type === "flexible";
    if (!task || !movable) return [];
    // Blocks already finished are not a decision anymore.
    if (endMs(appointment.starts_at, appointment.ends_at, task.estimated_min) <= nowMs) return [];
    return [{ appointment, task }];
  });
  const flexibleIds = new Set(flexible.map(({ appointment }) => appointment.id));

  const kept: KeptItem[] = [];
  for (const event of todayEvents) {
    if (flexibleIds.has(event.id)) continue;
    if (!event.is_all_day && endMs(event.starts_at, event.ends_at, 30) <= nowMs) continue;
    kept.push({
      id: event.id,
      title: event.title,
      startsAt: event.starts_at,
      endsAt: event.ends_at,
      isAllDay: event.is_all_day,
      reason: event.is_household_shared
        ? "Shared household commitment — never moved automatically."
        : event.is_all_day
          ? "All-day marker — stays."
          : "Fixed commitment — the smaller day is built around it.",
    });
  }

  const essential: typeof flexible = [];
  const postponable: typeof flexible = [];
  for (const item of flexible) {
    const reason = essentialReason(item.task, date, tomorrow);
    if (reason) {
      essential.push(item);
      kept.push({
        id: item.appointment.id,
        title: item.appointment.title,
        startsAt: item.appointment.starts_at,
        endsAt: item.appointment.ends_at,
        isAllDay: false,
        reason,
      });
    } else {
      postponable.push(item);
    }
  }
  kept.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

  const tomorrowStart = localTimeMs(tomorrow, "00:00", timezoneOffsetMinutes);
  const occupied = tomorrowBusy.map(({ start, end }) => ({ start, end }));
  const moves: ReplanMove[] = [];
  const staying: KeptItem[] = [];

  const ranked = rankTasks(postponable.map(({ task }) => task));
  const byTaskId = new Map(postponable.map((item) => [item.task.id, item]));
  for (const task of ranked) {
    const item = byTaskId.get(task.id);
    if (!item) continue;
    const { appointment } = item;
    const durationMs = Math.max(
      10 * MINUTE,
      endMs(appointment.starts_at, appointment.ends_at, task.estimated_min) -
        Date.parse(appointment.starts_at),
    );
    const gaps = computeGaps(
      tomorrow,
      tomorrowPrefs,
      occupied,
      tomorrowStart,
      timezoneOffsetMinutes,
    );
    const gap = gaps.find((candidate) => candidate.end - candidate.start >= durationMs);
    if (!gap || moves.length >= MAX_MOVES) {
      staying.push({
        id: appointment.id,
        title: appointment.title,
        startsAt: appointment.starts_at,
        endsAt: appointment.ends_at,
        isAllDay: false,
        reason:
          moves.length >= MAX_MOVES
            ? "Stays today — one preview can only move so much; run it again after approving."
            : "Stays today — no safe opening inside tomorrow's working hours.",
      });
      continue;
    }
    const toStart = gap.start;
    const toEnd = toStart + durationMs;
    moves.push({
      appointmentId: appointment.id,
      taskId: task.id,
      title: appointment.title,
      fromStart: new Date(appointment.starts_at).toISOString(),
      fromEnd: new Date(
        endMs(appointment.starts_at, appointment.ends_at, task.estimated_min),
      ).toISOString(),
      toStart: new Date(toStart).toISOString(),
      toEnd: new Date(toEnd).toISOString(),
      reason: "low-energy",
      conflictsWith: null,
      version: appointment.updated_at ?? appointment.starts_at,
    });
    occupied.push({ start: toStart, end: toEnd + tomorrowPrefs.break_length_min * MINUTE });
  }

  return {
    date,
    tomorrow,
    previewId,
    signature: "",
    generatedAt: new Date(nowMs).toISOString(),
    kept,
    moves,
    staying,
    reclaimedMinutes: moves.reduce(
      (sum, move) =>
        sum + Math.round((Date.parse(move.fromEnd) - Date.parse(move.fromStart)) / MINUTE),
      0,
    ),
  };
}
