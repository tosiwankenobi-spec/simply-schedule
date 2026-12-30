import { describe, expect, it } from "vitest";
import {
  classifyMove,
  detectConflicts,
  findFreeSlots,
  type SmartEvent,
} from "../src/lib/smart-scheduling";

const NOW = Date.parse("2027-01-04T12:00:00Z");
const HORIZON = NOW + 14 * 86400000;

function event(
  id: string,
  start: string,
  end: string | null,
  extra: Partial<SmartEvent> = {},
): SmartEvent {
  return {
    id,
    title: id,
    starts_at: start,
    ends_at: end,
    is_all_day: false,
    declined: false,
    ...extra,
  };
}

describe("conflict detection", () => {
  it("lists timed events that overlap, with the overlapping stretch", () => {
    const groups = detectConflicts(
      [
        event("a", "2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z"),
        event("b", "2027-01-05T15:30:00Z", "2027-01-05T16:30:00Z"),
        event("c", "2027-01-06T15:00:00Z", "2027-01-06T16:00:00Z"),
      ],
      { nowMs: NOW, horizonEndMs: HORIZON },
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.eventIds).toEqual(["a", "b"]);
    expect(new Date(groups[0]!.overlapStart).toISOString()).toBe("2027-01-05T15:30:00.000Z");
    expect(new Date(groups[0]!.overlapEnd).toISOString()).toBe("2027-01-05T16:00:00.000Z");
  });

  it("does not count events that only touch", () => {
    const groups = detectConflicts(
      [
        event("a", "2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z"),
        event("b", "2027-01-05T16:00:00Z", "2027-01-05T17:00:00Z"),
      ],
      { nowMs: NOW, horizonEndMs: HORIZON },
    );
    expect(groups).toEqual([]);
  });

  it("ignores all-day events, declined invitations and day-long markers", () => {
    const groups = detectConflicts(
      [
        event("meeting", "2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z"),
        event("holiday", "2027-01-05T00:00:00Z", "2027-01-06T00:00:00Z", { is_all_day: true }),
        event("declined", "2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z", { declined: true }),
        event("trip", "2027-01-05T06:00:00Z", "2027-01-06T05:00:00Z"),
      ],
      { nowMs: NOW, horizonEndMs: HORIZON },
    );
    expect(groups).toEqual([]);
  });

  it("ignores overlaps that are already over or beyond the window", () => {
    const groups = detectConflicts(
      [
        event("past1", "2027-01-03T15:00:00Z", "2027-01-03T16:00:00Z"),
        event("past2", "2027-01-03T15:30:00Z", "2027-01-03T16:30:00Z"),
        event("far1", "2027-02-20T15:00:00Z", "2027-02-20T16:00:00Z"),
        event("far2", "2027-02-20T15:30:00Z", "2027-02-20T16:30:00Z"),
      ],
      { nowMs: NOW, horizonEndMs: HORIZON },
    );
    expect(groups).toEqual([]);
  });

  it("flags the same event seen in two calendars as a likely duplicate", () => {
    const groups = detectConflicts(
      [
        event("g", "2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z", { title: "Dentist" }),
        event("o", "2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z", { title: " dentist " }),
      ],
      { nowMs: NOW, horizonEndMs: HORIZON },
    );
    expect(groups[0]!.likelyDuplicate).toBe(true);
  });

  it("returns nothing for an empty schedule", () => {
    expect(detectConflicts([], { nowMs: NOW, horizonEndMs: HORIZON })).toEqual([]);
  });
});

describe("reschedule suggestions", () => {
  const HOUR = 3600000;
  const gap = (start: string, end: string) => ({ start: Date.parse(start), end: Date.parse(end) });

  it("offers the next free slots of the same length, in order, inside free windows only", () => {
    const slots = findFreeSlots({
      durationMs: HOUR,
      fromMs: Date.parse("2027-01-05T15:00:00Z"),
      gaps: [
        gap("2027-01-05T15:00:00Z", "2027-01-05T15:30:00Z"), // too short
        gap("2027-01-05T16:30:00Z", "2027-01-05T18:00:00Z"),
        gap("2027-01-06T15:00:00Z", "2027-01-06T23:00:00Z"),
      ],
    });
    expect(slots.map((s) => s.startsAt)).toEqual([
      "2027-01-05T16:30:00.000Z",
      "2027-01-06T15:00:00.000Z",
      "2027-01-06T16:00:00.000Z",
    ]);
    for (const slot of slots) {
      expect(Date.parse(slot.endsAt) - Date.parse(slot.startsAt)).toBe(HOUR);
    }
  });

  it("never suggests a time before now and rounds up to the quarter hour", () => {
    const slots = findFreeSlots({
      durationMs: HOUR / 2,
      fromMs: Date.parse("2027-01-05T15:07:00Z"),
      gaps: [gap("2027-01-05T14:00:00Z", "2027-01-05T18:00:00Z")],
      limit: 1,
    });
    expect(slots[0]!.startsAt).toBe("2027-01-05T15:15:00.000Z");
  });

  it("returns no suggestions when nothing fits", () => {
    expect(
      findFreeSlots({
        durationMs: 2 * HOUR,
        fromMs: NOW,
        gaps: [gap("2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z")],
      }),
    ).toEqual([]);
  });
});

describe("where a move is applied", () => {
  const base = { is_all_day: false, provider: null, source: "manual", calendar_event_id: null };

  it("moves Chronos-V events locally and linked events at their provider", () => {
    expect(classifyMove(base).target).toBe("chronos");
    expect(
      classifyMove({ ...base, provider: "google_calendar", calendar_event_id: "g1" }).target,
    ).toBe("google_calendar");
    expect(
      classifyMove({
        ...base,
        provider: "microsoft_outlook",
        source: "microsoft_outlook",
        calendar_event_id: "o1",
      }).target,
    ).toBe("microsoft_outlook");
  });

  it("refuses, with a reason, events it cannot move at the source", () => {
    const cases = [
      { ...base, is_all_day: true },
      { ...base, provider: "microsoft_outlook", source: "calendar_import" },
      { ...base, provider: "device_calendar", source: "calendar_import" },
      {
        ...base,
        provider: "microsoft_outlook",
        source: "microsoft_outlook",
        calendar_event_id: "o1",
        calendarEditable: false,
      },
    ];
    for (const row of cases) {
      const result = classifyMove(row);
      expect(result.target).toBe("unmovable");
      expect(result.reason).toBeTruthy();
    }
  });
});
