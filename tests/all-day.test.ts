import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { format } from "date-fns";
import {
  allDayDateKey,
  allDayLastDateKey,
  compareForDisplay,
  displayEnd,
  displayStart,
  eventDayKey,
  googleEventTimes,
  googleTimePayload,
  occursOnDay,
  timeRangeLabel,
} from "@/lib/all-day";

const clock = (d: Date) => format(d, "h:mm a");
const originalTz = process.env["TZ"];
function setZone(zone: string) {
  process.env["TZ"] = zone;
}
afterAll(() => {
  if (originalTz === undefined) delete process.env["TZ"];
  else process.env["TZ"] = originalTz;
});

describe("all-day events in America/Regina (UTC-6)", () => {
  beforeAll(() => setZone("America/Regina"));

  test("the viewer's clock really is Regina", () => {
    expect(format(new Date("2027-02-14T00:00:00Z"), "MMM d h:mm a")).toBe("Feb 13 6:00 PM");
  });

  test("Google all-day 2027-02-14 shows on Feb 14 as All day, not Feb 13 6 PM", () => {
    const times = googleEventTimes({ date: "2027-02-14" }, { date: "2027-02-15" });
    expect(times).toEqual({
      starts_at: "2027-02-14T00:00:00.000Z",
      ends_at: "2027-02-15T00:00:00.000Z",
      is_all_day: true,
    });
    const event = { ...times!, timezone: "UTC" };
    expect(eventDayKey(event)).toBe("2027-02-14");
    expect(format(displayStart(event), "EEEE, MMM d")).toBe("Sunday, Feb 14");
    expect(timeRangeLabel(event, clock)).toBe("All day");
    expect(occursOnDay(event, "2027-02-14")).toBe(true);
    expect(occursOnDay(event, "2027-02-13")).toBe(false);
    expect(occursOnDay(event, "2027-02-15")).toBe(false);
    // Still "upcoming" until the end of Feb 14 local time.
    expect(format(displayEnd(event)!, "MMM d h:mm a")).toBe("Feb 15 12:00 AM");
  });

  test("a timed event keeps its real local time", () => {
    const times = googleEventTimes(
      { dateTime: "2027-02-14T14:00:00-06:00" },
      { dateTime: "2027-02-14T15:30:00-06:00" },
    );
    expect(times).toEqual({
      starts_at: "2027-02-14T20:00:00.000Z",
      ends_at: "2027-02-14T21:30:00.000Z",
      is_all_day: false,
    });
    const event = { ...times!, timezone: "UTC" };
    expect(eventDayKey(event)).toBe("2027-02-14");
    expect(timeRangeLabel(event, clock)).toBe("2:00 PM – 3:30 PM");
  });

  test("a late-evening timed event stays on its local day", () => {
    const event = {
      starts_at: "2027-02-15T04:30:00.000Z",
      ends_at: "2027-02-15T05:00:00.000Z",
      is_all_day: false,
    };
    expect(eventDayKey(event)).toBe("2027-02-14");
    expect(timeRangeLabel(event, clock)).toBe("10:30 PM – 11:00 PM");
  });

  test("all-day items lead their own day and never fall into the day before", () => {
    const valentines = {
      id: "v",
      starts_at: "2027-02-14T00:00:00.000Z",
      ends_at: "2027-02-15T00:00:00.000Z",
      is_all_day: true,
    };
    const saturdayDinner = {
      id: "d",
      starts_at: "2027-02-14T01:00:00.000Z", // Sat Feb 13, 7 PM Regina
      ends_at: "2027-02-14T02:00:00.000Z",
      is_all_day: false,
    };
    const sundayBrunch = {
      id: "b",
      starts_at: "2027-02-14T17:00:00.000Z", // Sun Feb 14, 11 AM Regina
      ends_at: null,
      is_all_day: false,
    };
    const order = [sundayBrunch, valentines, saturdayDinner].sort(compareForDisplay);
    expect(order.map((e) => e.id)).toEqual(["d", "v", "b"]);
    expect(order.map(eventDayKey)).toEqual(["2027-02-13", "2027-02-14", "2027-02-14"]);
  });

  test("multi-day all-day events cover each of their dates, end exclusive", () => {
    const trip = googleEventTimes({ date: "2026-10-21" }, { date: "2026-10-24" })!;
    expect(allDayLastDateKey(trip)).toBe("2026-10-23");
    expect(occursOnDay(trip, "2026-10-23")).toBe(true);
    expect(occursOnDay(trip, "2026-10-24")).toBe(false);
  });

  test("all-day events go back to Google as dates, timed ones as instants", () => {
    const allDay = {
      starts_at: "2027-02-14T00:00:00.000Z",
      ends_at: "2027-02-15T00:00:00.000Z",
      is_all_day: true,
    };
    expect(googleTimePayload(allDay)).toEqual({
      start: { date: "2027-02-14" },
      end: { date: "2027-02-15" },
    });
    expect(googleTimePayload(allDay, { patch: true }).start).toEqual({
      date: "2027-02-14",
      dateTime: null,
    });
    expect(
      googleTimePayload({
        starts_at: "2027-02-14T20:00:00.000Z",
        ends_at: "2027-02-14T21:00:00.000Z",
        is_all_day: false,
      }),
    ).toEqual({
      start: { dateTime: "2027-02-14T20:00:00.000Z" },
      end: { dateTime: "2027-02-14T21:00:00.000Z" },
    });
  });

  test("rejects unusable Google times", () => {
    expect(googleEventTimes({ date: "14/02/2027" }, undefined)).toBeNull();
    expect(googleEventTimes(undefined, undefined)).toBeNull();
    expect(googleEventTimes({ date: "2027-02-14" }, undefined)?.ends_at).toBe(
      "2027-02-15T00:00:00.000Z",
    );
  });
});

describe("daylight-saving dates", () => {
  test.each([
    ["America/Toronto", "2027-03-14"], // clocks go forward
    ["America/Toronto", "2027-11-07"], // clocks go back
    ["Europe/London", "2027-03-28"],
    ["Pacific/Auckland", "2027-09-26"],
    ["America/Regina", "2027-03-14"], // no DST in Saskatchewan
  ])("Google all-day in %s on %s stays on that date", (zone, date) => {
    setZone(zone);
    const event = googleEventTimes({ date }, undefined)!;
    expect(eventDayKey(event)).toBe(date);
    expect(format(displayStart(event), "yyyy-MM-dd HH:mm")).toBe(`${date} 00:00`);
    expect(allDayLastDateKey(event)).toBe(date);
    expect(timeRangeLabel(event, clock)).toBe("All day");
  });

  test("an all-day routine stored at local midnight keeps its date across DST", () => {
    setZone("America/Regina"); // viewer is elsewhere than the event's zone
    const springForward = {
      starts_at: "2027-03-14T05:00:00.000Z", // midnight EST
      ends_at: "2027-03-15T04:00:00.000Z", // midnight EDT, 23 hours later
      is_all_day: true,
      timezone: "America/Toronto",
    };
    expect(allDayDateKey(springForward.starts_at, springForward.timezone)).toBe("2027-03-14");
    expect(allDayLastDateKey(springForward)).toBe("2027-03-14");
    expect(googleTimePayload(springForward)).toEqual({
      start: { date: "2027-03-14" },
      end: { date: "2027-03-15" },
    });
    const fallBack = {
      starts_at: "2027-11-07T04:00:00.000Z",
      ends_at: "2027-11-08T05:00:00.000Z", // 25 hours later
      is_all_day: true,
      timezone: "America/Toronto",
    };
    expect(eventDayKey(fallBack)).toBe("2027-11-07");
    expect(allDayLastDateKey(fallBack)).toBe("2027-11-07");
  });

  test("timed events on DST days keep their local clock time", () => {
    setZone("America/Toronto");
    const event = {
      starts_at: "2027-03-14T13:00:00.000Z",
      ends_at: "2027-03-14T14:00:00.000Z",
      is_all_day: false,
    };
    expect(timeRangeLabel(event, clock)).toBe("9:00 AM – 10:00 AM");
    expect(eventDayKey(event)).toBe("2027-03-14");
  });
});
