import { describe, expect, test } from "vitest";
import { nextWelcomeAction, summarizeWelcomeProgress } from "../src/lib/welcome-progress";

describe("welcome progress", () => {
  test("starts empty without inventing completion", () => {
    expect(
      summarizeWelcomeProgress({
        profileCount: 0,
        calendarSyncCount: 0,
        importedCalendarEventCount: 0,
        taskCount: 0,
      }),
    ).toEqual({
      rhythmReady: false,
      calendarReady: false,
      taskCaptured: false,
      completed: 0,
      total: 3,
    });
  });

  test("recognizes a successful calendar sync or an imported calendar event", () => {
    const synced = summarizeWelcomeProgress({
      profileCount: 1,
      calendarSyncCount: 1,
      importedCalendarEventCount: 0,
      taskCount: 0,
    });
    const imported = summarizeWelcomeProgress({
      profileCount: 1,
      calendarSyncCount: 0,
      importedCalendarEventCount: 2,
      taskCount: 1,
    });

    expect(synced.calendarReady).toBe(true);
    expect(synced.completed).toBe(2);
    expect(imported.calendarReady).toBe(true);
    expect(imported.completed).toBe(3);
  });
  test("next action walks rhythm, calendar, first task, then today", () => {
    const base = { rhythmReady: false, calendarReady: false, taskCaptured: false };
    expect(nextWelcomeAction(base).to).toBe("/planner/preferences");
    expect(nextWelcomeAction({ ...base, rhythmReady: true }).to).toBe("/setup/sync");
    expect(nextWelcomeAction({ ...base, rhythmReady: true }, { calendarSkipped: true }).to).toBe(
      "/welcome",
    );
    expect(
      nextWelcomeAction({ rhythmReady: true, calendarReady: true, taskCaptured: true }).to,
    ).toBe("/today");
  });

  test("skipping the calendar never blocks reaching today's plan", () => {
    expect(
      nextWelcomeAction(
        { rhythmReady: true, calendarReady: false, taskCaptured: true },
        { calendarSkipped: true },
      ).to,
    ).toBe("/today");
  });
});
