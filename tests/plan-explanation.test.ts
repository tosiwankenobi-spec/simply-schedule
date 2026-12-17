import { describe, expect, test } from "vitest";
import { explainPlanItem, type ExplainableEvent } from "../src/lib/plan-explanation";

function event(overrides: Partial<ExplainableEvent> = {}): ExplainableEvent {
  return {
    id: "evt-1",
    title: "Report draft",
    starts_at: "2026-12-17T15:00:00.000Z",
    ends_at: "2026-12-17T16:00:00.000Z",
    duration_min: 60,
    is_all_day: false,
    commitment_type: "flexible",
    source: "task",
    source_label: "Task",
    location: null,
    is_household_shared: false,
    shared_by_name: null,
    ...overrides,
  };
}

describe("why this plan", () => {
  test("explains a flexible task block from its stored priority and deadline", () => {
    const result = explainPlanItem({
      event: event(),
      task: {
        title: "Report draft",
        estimated_min: 60,
        priority: 1,
        energy: "deep",
        deadline: "2026-12-17",
        status: "scheduled",
      },
      today: "2026-12-17",
    });
    expect(result.movable).toBe(true);
    expect(result.reasons.join(" ")).toContain("due today");
    expect(result.reasons.join(" ")).toContain("deep-energy");
    expect(result.ifMoved.join(" ")).toContain("refuse a move past the deadline");
  });

  test("never claims Chronos-V chose the time of a fixed calendar event", () => {
    const result = explainPlanItem({
      event: event({
        commitment_type: "fixed",
        source: "google_calendar",
        source_label: "Google Calendar",
        title: "Dentist",
        location: "Clinic",
      }),
      today: "2026-12-17",
    });
    expect(result.movable).toBe(false);
    expect(result.reasons.join(" ")).toContain("does not choose this time");
    expect(result.constraints.join(" ")).toContain("never move it");
    expect(result.ifMoved.join(" ")).toContain("will not move this");
  });

  test("reports neighbour gaps and overlaps from the actual timeline", () => {
    const previous = event({
      id: "prev",
      title: "Standup",
      starts_at: "2026-12-17T14:00:00.000Z",
      ends_at: "2026-12-17T14:30:00.000Z",
      duration_min: 30,
    });
    const next = event({
      id: "next",
      title: "Pickup",
      starts_at: "2026-12-17T16:00:00.000Z",
      ends_at: "2026-12-17T16:30:00.000Z",
      duration_min: 30,
    });
    const result = explainPlanItem({ event: event(), previous, next, today: "2026-12-17" });
    expect(result.constraints.join(" ")).toContain("30m of open time after “Standup”");
    expect(result.constraints.join(" ")).toContain("no buffer");
  });

  test("household-shared blocks are protected even when marked flexible", () => {
    const result = explainPlanItem({
      event: event({ is_household_shared: true, shared_by_name: "Morgan" }),
      today: "2026-12-17",
    });
    expect(result.movable).toBe(false);
    expect(result.constraints.join(" ")).toContain("Morgan");
  });
});
