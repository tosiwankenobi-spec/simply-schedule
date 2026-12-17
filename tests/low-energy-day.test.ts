import { describe, expect, test } from "vitest";
import { buildLowEnergyPreview, nextDate } from "../src/lib/low-energy-day";
import type { ReplanAppointment } from "../src/lib/replan-day";
import type { Prefs, TaskRow } from "../src/lib/tasks.server";

const prefs: Prefs = {
  id: "profile",
  name: "Workday",
  work_start: "09:00",
  work_end: "18:00",
  default_meeting_min: 30,
  break_every_min: 90,
  break_length_min: 10,
  lunch_at: "12:30",
  lunch_length_min: 0,
  notes: null,
};

function task(id: string, appointmentId: string, overrides: Partial<TaskRow> = {}): TaskRow {
  return {
    id,
    title: id,
    notes: null,
    estimated_min: 60,
    priority: 2,
    energy: "any",
    deadline: null,
    status: "scheduled",
    scheduled_appointment_id: appointmentId,
    created_at: "2026-12-16T00:00:00.000Z",
    ...overrides,
  };
}

function block(id: string, start: string, end: string): ReplanAppointment {
  return {
    id,
    title: id,
    starts_at: start,
    ends_at: end,
    source: "task",
    commitment_type: "flexible",
    updated_at: "2026-12-17T08:00:00.000Z",
  };
}

const DATE = "2026-12-17";
const NOW = Date.parse("2026-12-17T08:00:00.000Z");

describe("low-energy day preview", () => {
  test("nextDate rolls over month and year", () => {
    expect(nextDate("2026-12-31")).toBe("2027-01-01");
  });

  test("keeps fixed, high-priority and due-soon work; postpones the rest to tomorrow", () => {
    const appointments = [
      block("essential-priority", "2026-12-17T09:00:00.000Z", "2026-12-17T10:00:00.000Z"),
      block("essential-deadline", "2026-12-17T10:00:00.000Z", "2026-12-17T11:00:00.000Z"),
      block("postpone-me", "2026-12-17T11:00:00.000Z", "2026-12-17T12:00:00.000Z"),
    ];
    const result = buildLowEnergyPreview({
      date: DATE,
      previewId: "preview",
      nowMs: NOW,
      timezoneOffsetMinutes: 0,
      tomorrowPrefs: prefs,
      tasks: [
        task("t1", "essential-priority", { priority: 1 }),
        task("t2", "essential-deadline", { deadline: "2026-12-18" }),
        task("t3", "postpone-me", { priority: 3 }),
      ],
      appointments,
      todayEvents: [
        {
          id: "dentist",
          title: "Dentist",
          starts_at: "2026-12-17T13:00:00.000Z",
          ends_at: "2026-12-17T14:00:00.000Z",
          is_all_day: false,
          commitment_type: "fixed",
          source: "google_calendar",
        },
        ...appointments.map((a) => ({
          id: a.id,
          title: a.title,
          starts_at: a.starts_at,
          ends_at: a.ends_at,
          is_all_day: false,
          commitment_type: "flexible",
          source: "task",
        })),
      ],
      tomorrowBusy: [],
    });

    expect(result.kept.map((item) => item.id)).toEqual([
      "essential-priority",
      "essential-deadline",
      "dentist",
    ]);
    expect(result.moves).toHaveLength(1);
    expect(result.moves[0]).toMatchObject({
      appointmentId: "postpone-me",
      reason: "low-energy",
      toStart: "2026-12-18T09:00:00.000Z",
      toEnd: "2026-12-18T10:00:00.000Z",
    });
    expect(result.reclaimedMinutes).toBe(60);
    expect(result.staying).toEqual([]);
  });

  test("a block with no safe opening tomorrow stays today instead of overlapping", () => {
    const appointments = [
      block("postpone-me", "2026-12-17T11:00:00.000Z", "2026-12-17T12:00:00.000Z"),
    ];
    const result = buildLowEnergyPreview({
      date: DATE,
      previewId: "preview",
      nowMs: NOW,
      timezoneOffsetMinutes: 0,
      tomorrowPrefs: prefs,
      tasks: [task("t3", "postpone-me", { priority: 3 })],
      appointments,
      todayEvents: [],
      tomorrowBusy: [
        {
          id: "all-day-meetings",
          title: "Offsite",
          start: Date.parse("2026-12-18T09:00:00.000Z"),
          end: Date.parse("2026-12-18T18:00:00.000Z"),
        },
      ],
    });
    expect(result.moves).toEqual([]);
    expect(result.staying[0]?.reason).toContain("no safe opening");
  });

  test("finished blocks are not offered as a decision", () => {
    const appointments = [
      block("done-block", "2026-12-17T06:00:00.000Z", "2026-12-17T07:00:00.000Z"),
    ];
    const result = buildLowEnergyPreview({
      date: DATE,
      previewId: "preview",
      nowMs: NOW,
      timezoneOffsetMinutes: 0,
      tomorrowPrefs: prefs,
      tasks: [task("t1", "done-block", { priority: 3 })],
      appointments,
      todayEvents: [],
      tomorrowBusy: [],
    });
    expect(result.moves).toEqual([]);
    expect(result.kept).toEqual([]);
    expect(result.staying).toEqual([]);
  });
});
