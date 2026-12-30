import { createServerFn } from "@tanstack/react-start";
import { planningHorizonDays } from "./billing";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  forecastDates,
  normalizeTimeZone,
  overlapsRange,
  resolveProfileIdForDate,
  zonedInstant,
  type ProfileAssignment,
} from "./capacity-forecast";
import {
  SMART_HORIZON_DAYS,
  classifyMove,
  detectConflicts,
  findFreeSlots,
  occupiesTime,
  smartInterval,
  sourceLabel,
  type RescheduleResult,
  type SmartConflict,
  type SmartEvent,
  type SmartSchedule,
} from "./smart-scheduling";
import type { PlannerScheduleEvent, Prefs } from "./tasks.server";

/** Working-hours shape only — planner notes are never needed here. */
const PROFILE_COLS =
  "id,name,is_default,work_start,work_end,default_meeting_min,break_every_min,break_length_min,lunch_at,lunch_length_min";
const TRAVEL_PREF_COLS =
  "travel_reminders_enabled,travel_mode,default_travel_min,travel_buffer_min,default_prep_min";
const EVENT_COLS =
  "id,title,starts_at,ends_at,location,is_all_day,provider,source,calendar_id,calendar_event_id,source_metadata,travel_minutes,preparation_minutes";

const OVERLAP_LOOKBACK_MS = 24 * 60 * 60 * 1000;
/** Keeps the response small; the screen says when more exist. */
const MAX_CONFLICTS = 25;

const FALLBACK_PREFS: Prefs = {
  id: "",
  name: "Default",
  work_start: "09:00",
  work_end: "18:00",
  default_meeting_min: 30,
  break_every_min: 90,
  break_length_min: 10,
  lunch_at: "12:30",
  lunch_length_min: 45,
  notes: null,
};

function metadataOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

const scheduleInput = z.object({
  /** IANA zone from the browser; anything unrecognised falls back to UTC. */
  timeZone: z.string().max(80).optional(),
});

/**
 * Read-only: finds overlapping events in the person's real schedule for the
 * next 14 days and, for each event Chronos-V can move, the next free slots of
 * the same length inside their working hours. Never writes and never calls AI.
 */
export const getSmartSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scheduleInput.parse(input))
  .handler(async ({ data, context }): Promise<SmartSchedule> => {
    const [tasksServer, notificationsServer, travelIntelligence] = await Promise.all([
      import("./tasks.server"),
      import("./notifications.server"),
      import("./travel-intelligence"),
    ]);

    const nowMs = Date.now();
    const timeZone = normalizeTimeZone(data.timeZone);
    // Free looks 7 days ahead, Plus 14 — decided on the server from the plan.
    const { getPlanForUser } = await import("./billing.server");
    const horizonDays = Math.min(
      SMART_HORIZON_DAYS,
      planningHorizonDays(await getPlanForUser(context.userId)),
    );
    const dates = forecastDates(timeZone, nowMs, horizonDays);
    const firstDate = dates[0]!;
    const lastDate = dates[dates.length - 1]!;
    const rangeEndMs = lastDate.endMs;
    const queryStart = new Date(firstDate.startMs - OVERLAP_LOOKBACK_MS).toISOString();
    const rangeEnd = new Date(rangeEndMs).toISOString();

    const [
      eventResult,
      travelResult,
      assignmentResult,
      profileResult,
      outlookCalendarResult,
      syncStateResult,
      importedResult,
    ] = await Promise.all([
      context.supabase
        .from("appointments")
        .select(EVENT_COLS)
        .eq("user_id", context.userId)
        .gte("starts_at", queryStart)
        .lt("starts_at", rangeEnd)
        .order("starts_at")
        .order("id")
        .limit(1000),
      context.supabase
        .from("notification_prefs")
        .select(TRAVEL_PREF_COLS)
        .eq("user_id", context.userId)
        .maybeSingle(),
      context.supabase
        .from("planner_profile_assignments")
        .select("profile_id,start_date,end_date")
        .eq("user_id", context.userId)
        .lte("start_date", lastDate.date)
        .gte("end_date", firstDate.date)
        .order("created_at", { ascending: false }),
      context.supabase
        .from("planner_profiles")
        .select(PROFILE_COLS)
        .eq("user_id", context.userId)
        .order("is_default", { ascending: false }),
      context.supabase
        .from("outlook_calendars")
        .select("calendar_id,name,can_edit")
        .eq("user_id", context.userId),
      context.supabase
        .from("sync_state")
        .select("provider,last_synced_at,last_success_at")
        .eq("user_id", context.userId),
      context.supabase
        .from("appointments")
        .select("id")
        .eq("user_id", context.userId)
        .eq("source", "calendar_import")
        .limit(1),
    ]);

    if (
      eventResult.error ||
      travelResult.error ||
      assignmentResult.error ||
      profileResult.error ||
      outlookCalendarResult.error ||
      syncStateResult.error ||
      importedResult.error
    ) {
      throw new Error("Your schedule could not be checked right now. Please try again.");
    }

    const rows = eventResult.data ?? [];
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const outlookCalendars = new Map(
      (outlookCalendarResult.data ?? []).map((c) => [c.calendar_id, c]),
    );

    const events: SmartEvent[] = rows.map((row) => ({
      id: row.id,
      title: row.title || "Untitled event",
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      is_all_day: row.is_all_day,
      declined: metadataOf(row.source_metadata)["response_status"] === "declined",
    }));

    const groups = detectConflicts(events, { nowMs, horizonEndMs: rangeEndMs });
    const eventsChecked = events.filter((event) => {
      if (!occupiesTime(event)) return false;
      const interval = smartInterval(event)!;
      return interval.end > nowMs && interval.start < rangeEndMs;
    }).length;

    const profiles: Prefs[] = (profileResult.data ?? []).map((row) => ({
      ...(row as unknown as Omit<Prefs, "notes">),
      notes: null,
    }));
    const profileById = new Map(profiles.map((p) => [p.id, p]));
    const assignments = (assignmentResult.data ?? []) as ProfileAssignment[];
    const prefsFor = (date: string): Prefs => {
      const assignedId = resolveProfileIdForDate(assignments, date);
      return (assignedId ? profileById.get(assignedId) : undefined) ?? profiles[0] ?? FALLBACK_PREFS;
    };
    const travelPreferences = travelIntelligence.normalizeTravelPreferences(
      travelResult.data ?? notificationsServer.DEFAULT_PREFS,
    );
    const resolveLocal = (day: string, hhmm: string) => zonedInstant(timeZone, day, hhmm);

    // Everything that takes up time, in the shape the planner uses, so travel
    // and preparation time before an appointment is protected here too.
    const busyEvents: PlannerScheduleEvent[] = events.filter((e) => occupiesTime(e)).map((e) => {
      const row = rowById.get(e.id)!;
      return {
        id: e.id,
        title: e.title,
        starts_at: e.starts_at,
        ends_at: e.ends_at,
        location: row.location,
        is_all_day: false,
        travel_minutes: row.travel_minutes,
        preparation_minutes: row.preparation_minutes,
      };
    });

    /** Free windows across the horizon with one event taken out of the way. */
    const gapsWithout = (eventId: string) =>
      dates.flatMap(({ date, offsetMinutes, startMs, endMs }) => {
        const prefs = prefsFor(date);
        const dayEvents = busyEvents.filter(
          (event) =>
            event.id !== eventId && overlapsRange(event, startMs, endMs, prefs.default_meeting_min),
        );
        const busy = tasksServer.buildPlannerBusyIntervals(
          dayEvents,
          travelPreferences,
          prefs.default_meeting_min,
        );
        return tasksServer.computeGaps(date, prefs, busy, nowMs, offsetMinutes, resolveLocal);
      });

    const conflicts: SmartConflict[] = groups.slice(0, MAX_CONFLICTS).map((group) => ({
      id: group.id,
      overlapStart: new Date(group.overlapStart).toISOString(),
      overlapEnd: new Date(group.overlapEnd).toISOString(),
      likelyDuplicate: group.likelyDuplicate,
      events: group.eventIds.map((eventId) => {
        const row = rowById.get(eventId)!;
        const interval = smartInterval(row)!;
        const metadata = metadataOf(row.source_metadata);
        const outlookCalendar =
          row.provider === "microsoft_outlook" && row.calendar_id
            ? outlookCalendars.get(row.calendar_id)
            : undefined;
        const move = classifyMove({
          is_all_day: row.is_all_day,
          provider: row.provider,
          source: row.source,
          calendar_event_id: row.calendar_event_id,
          ...(outlookCalendar ? { calendarEditable: outlookCalendar.can_edit } : {}),
        });
        const movable = move.target !== "unmovable";
        return {
          id: row.id,
          title: row.title || "Untitled event",
          startsAt: new Date(interval.start).toISOString(),
          endsAt: new Date(interval.end).toISOString(),
          durationMin: Math.round((interval.end - interval.start) / 60000),
          sourceLabel: sourceLabel({
            provider: row.provider,
            source: row.source,
            calendar_event_id: row.calendar_event_id,
            calendar_id: row.calendar_id,
            calendarName: outlookCalendar?.name ?? textOf(metadata["device_calendar_name"]),
            routineCategory: textOf(metadata["routine_category"]),
          }),
          movable,
          unmovableReason: move.reason,
          suggestions: movable
            ? findFreeSlots({
                durationMs: interval.end - interval.start,
                fromMs: Math.max(nowMs, interval.start),
                gaps: gapsWithout(row.id),
              })
            : [],
        };
      }),
    }));

    const todayPrefs = prefsFor(firstDate.date);
    const syncStates = syncStateResult.data ?? [];
    const synced = (prefix: string) =>
      syncStates.some(
        (s) =>
          typeof s.provider === "string" &&
          s.provider.startsWith(prefix) &&
          !s.provider.includes("mail") &&
          Boolean(s.last_success_at ?? s.last_synced_at),
      );

    return {
      timeZone,
      horizonDays,
      eventsChecked,
      conflicts,
      truncated: groups.length > MAX_CONFLICTS,
      workHours: {
        start: todayPrefs.work_start,
        end: todayPrefs.work_end,
        profile: todayPrefs.name,
      },
      connections: {
        google: synced("google_calendar"),
        outlook: synced("microsoft_outlook:"),
        imported: (importedResult.data ?? []).length > 0,
      },
    };
  });

const rescheduleInput = z.object({
  id: z.string().uuid(),
  startsAt: z
    .string()
    .refine((value) => Number.isFinite(Date.parse(value)), "Invalid date and time"),
  /** Only Undo sets this: it puts an event back where it was, overlap and all. */
  allowOverlap: z.boolean().default(false),
});

/**
 * Moves one event to a new start, keeping its length. For an event that lives
 * in Google Calendar or Outlook the provider is changed first; if it refuses,
 * nothing is changed anywhere and the result says so.
 */
export const applySmartReschedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => rescheduleInput.parse(input))
  .handler(async ({ data, context }): Promise<RescheduleResult> => {
    const { data: row, error: readError } = await context.supabase
      .from("appointments")
      .select(
        "id,title,starts_at,ends_at,is_all_day,provider,source,calendar_id,calendar_event_id,timezone,location,notes",
      )
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (readError) {
      return {
        ok: false,
        target: "unmovable",
        message: "Your schedule couldn't be read just now. Nothing changed.",
      };
    }
    if (!row) {
      return {
        ok: false,
        target: "unmovable",
        message: "That event is no longer on your schedule. Nothing changed.",
      };
    }

    const current = smartInterval(row);
    if (!current) {
      return { ok: false, target: "unmovable", message: "That event has no usable time." };
    }
    const newStart = Date.parse(data.startsAt);
    const newEnd = newStart + (current.end - current.start);
    const startsAt = new Date(newStart).toISOString();
    const endsAt = new Date(newEnd).toISOString();

    let calendarEditable: boolean | undefined;
    if (row.provider === "microsoft_outlook" && row.calendar_id) {
      const { data: calendar } = await context.supabase
        .from("outlook_calendars")
        .select("can_edit")
        .eq("user_id", context.userId)
        .eq("calendar_id", row.calendar_id)
        .maybeSingle();
      if (calendar) calendarEditable = calendar.can_edit;
    }
    const move = classifyMove({
      is_all_day: row.is_all_day,
      provider: row.provider,
      source: row.source,
      calendar_event_id: row.calendar_event_id,
      ...(calendarEditable === undefined ? {} : { calendarEditable }),
    });
    if (move.target === "unmovable") {
      return {
        ok: false,
        target: "unmovable",
        message: `${move.reason ?? "Chronos-V can't move this event."} Nothing changed.`,
      };
    }

    if (!data.allowOverlap) {
      if (newStart < Date.now() - 60_000) {
        return {
          ok: false,
          target: move.target,
          message: "That time has already passed. Nothing changed — refresh for new times.",
        };
      }
      // Re-check against the schedule as it is now, not as it was when the
      // suggestion was shown.
      const { data: nearby, error: nearbyError } = await context.supabase
        .from("appointments")
        .select("id,title,starts_at,ends_at,is_all_day,source_metadata")
        .eq("user_id", context.userId)
        .neq("id", row.id)
        .gte("starts_at", new Date(newStart - OVERLAP_LOOKBACK_MS).toISOString())
        .lt("starts_at", endsAt)
        .limit(500);
      if (nearbyError) {
        return {
          ok: false,
          target: move.target,
          message: "Your schedule couldn't be re-checked just now. Nothing changed.",
        };
      }
      const clash = (nearby ?? []).find((other) => {
        const event: SmartEvent = {
          id: other.id,
          title: other.title,
          starts_at: other.starts_at,
          ends_at: other.ends_at,
          is_all_day: other.is_all_day,
          declined: metadataOf(other.source_metadata)["response_status"] === "declined",
        };
        if (!occupiesTime(event)) return false;
        const interval = smartInterval(event)!;
        return interval.start < newEnd && interval.end > newStart;
      });
      if (clash) {
        return {
          ok: false,
          target: move.target,
          message: `That time is no longer free — it now overlaps “${clash.title}”. Nothing changed.`,
        };
      }
    }

    const previous = {
      startsAt: new Date(current.start).toISOString(),
      endsAt: new Date(current.end).toISOString(),
    };

    if (move.target === "google_calendar") {
      const { moveGoogleEventTime } = await import("./calendar.server");
      const result = await moveGoogleEventTime(
        context.supabase,
        context.userId,
        { id: row.id, calendar_event_id: row.calendar_event_id!, calendar_id: row.calendar_id },
        startsAt,
        endsAt,
      );
      if (!result.ok) return { ok: false, target: move.target, message: result.message };
      return {
        ok: true,
        target: move.target,
        message: result.note ?? "Updated in Google Calendar and Chronos-V.",
        previous,
      };
    }

    if (move.target === "microsoft_outlook") {
      const { moveOutlookEventTime } = await import("./outlook.server");
      const result = await moveOutlookEventTime(
        context.supabase,
        context.userId,
        {
          id: row.id,
          title: row.title,
          calendar_event_id: row.calendar_event_id!,
          timezone: row.timezone,
          location: row.location,
          notes: row.notes,
        },
        startsAt,
        endsAt,
      );
      if (!result.ok) return { ok: false, target: move.target, message: result.message };
      return {
        ok: true,
        target: move.target,
        message: result.note ?? "Updated in Outlook and Chronos-V.",
        previous,
      };
    }

    const { error: writeError } = await context.supabase
      .from("appointments")
      .update({ starts_at: startsAt, ends_at: endsAt })
      .eq("id", row.id)
      .eq("user_id", context.userId);
    if (writeError) {
      return {
        ok: false,
        target: "chronos",
        message: "Chronos-V couldn't save the new time. Nothing changed.",
      };
    }
    return { ok: true, target: "chronos", message: "Updated in Chronos-V.", previous };
  });
