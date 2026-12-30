import { describe, expect, it } from "vitest";

import {
  deriveConnectionHealth,
  overallHealth,
  relativeTime,
  retryDelayMs,
  shouldAutoSync,
} from "../src/lib/sync-health";
import { canMarkNoShow, dueReminder } from "../src/lib/booking-reminders";
import {
  processBookingReminders,
  type ReminderBooking,
  type ReminderStore,
} from "../src/lib/booking-reminders.server";
import { dayKeyInZone, formatWhenInZone, isValidTimeZone } from "../src/lib/booking-time";
import { resolveOnboarding } from "../src/lib/onboarding";
import { resolveSharedGoogleAccess } from "../src/lib/shared-google.server";
import { deriveSyncCentreRows } from "../src/lib/sync-centre";
import { deriveNeedsReauth, isRateLimitMessage } from "../src/lib/sync-status";

const NOW = Date.parse("2026-12-30T12:00:00.000Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();

describe("sync status", () => {
  const base = {
    connected: true,
    needsReauth: false,
    lastError: null,
    lastSuccessAt: iso(NOW - 3 * MIN),
    autoSync: true,
    syncing: false,
    nowMs: NOW,
  };

  it("is synced after a recent successful sync", () => {
    expect(deriveConnectionHealth(base)).toBe("synced");
  });
  it("is out of date after an hour without a successful sync", () => {
    expect(deriveConnectionHealth({ ...base, lastSuccessAt: iso(NOW - 61 * MIN) })).toBe("stale");
  });
  it("is failed while an error is recorded, and syncing while a run is in progress", () => {
    expect(deriveConnectionHealth({ ...base, lastError: "Google is unavailable" })).toBe("failed");
    expect(deriveConnectionHealth({ ...base, lastError: "x", syncing: true })).toBe("syncing");
  });
  it("needs reconnecting when the provider rejected the connection", () => {
    expect(deriveConnectionHealth({ ...base, needsReauth: true, syncing: true })).toBe("reconnect");
  });
  it("clears by itself: the same connection is synced again once a sync succeeds", () => {
    const failing = { ...base, lastError: "boom", lastSuccessAt: iso(NOW - 3 * HOUR) };
    expect(deriveConnectionHealth(failing)).toBe("failed");
    expect(deriveConnectionHealth({ ...failing, lastError: null, lastSuccessAt: iso(NOW) })).toBe(
      "synced",
    );
  });
  it("shows the most serious state overall", () => {
    expect(overallHealth(["synced", "failed", "stale"])).toBe("failed");
    expect(overallHealth([])).toBe("not-connected");
  });
  it("gives relative time without ever going negative", () => {
    expect(relativeTime(iso(NOW - 3 * MIN), NOW)).toBe("3 min ago");
    expect(relativeTime(iso(NOW + 5 * MIN), NOW)).toBe("just now");
    expect(relativeTime(null, NOW)).toBeNull();
  });
});

describe("automatic retry with backoff", () => {
  const base = {
    connected: true,
    needsReauth: false,
    autoSync: true,
    hasCalendars: true,
    lastSuccessAt: iso(NOW - 1 * MIN),
    hasError: false,
    freshForMs: 5 * MIN,
    consecutiveFailures: 0,
    nextRetryAtMs: null,
    syncing: false,
    online: true,
    nowMs: NOW,
  };
  it("backs off 1, 2, 4, 8, 15 then 30 minutes", () => {
    expect([1, 2, 3, 4, 5, 6, 9].map((n) => retryDelayMs(n) / MIN)).toEqual([1, 2, 4, 8, 15, 30, 30]);
  });
  it("does not sync again while the last success is fresh", () => {
    expect(shouldAutoSync(base)).toBe(false);
  });
  it("syncs when the last success is old or an error is waiting", () => {
    expect(shouldAutoSync({ ...base, lastSuccessAt: iso(NOW - 6 * MIN) })).toBe(true);
    expect(shouldAutoSync({ ...base, hasError: true })).toBe(true);
  });
  it("waits for the backoff time after a failure, then retries", () => {
    const failed = { ...base, hasError: true, consecutiveFailures: 2, nextRetryAtMs: NOW + 2 * MIN };
    expect(shouldAutoSync(failed)).toBe(false);
    expect(shouldAutoSync({ ...failed, nowMs: NOW + 2 * MIN })).toBe(true);
  });
  it("never retries when a reconnect is needed, offline, or already syncing", () => {
    expect(shouldAutoSync({ ...base, hasError: true, needsReauth: true })).toBe(false);
    expect(shouldAutoSync({ ...base, hasError: true, online: false })).toBe(false);
    expect(shouldAutoSync({ ...base, hasError: true, syncing: true })).toBe(false);
  });
});

describe("booking reminders", () => {
  const start = NOW + 30 * HOUR;
  const base = { startsAtMs: start, createdAtMs: NOW - 48 * HOUR, sent24h: false, sent1h: false };

  it("sends nothing more than a day ahead", () => {
    expect(dueReminder({ ...base, nowMs: NOW })).toBeNull();
  });
  it("sends the day-before reminder inside 24 hours, once", () => {
    expect(dueReminder({ ...base, nowMs: start - 23 * HOUR })).toBe("24h");
    expect(dueReminder({ ...base, nowMs: start - 23 * HOUR, sent24h: true })).toBeNull();
  });
  it("skips the day-before reminder for a booking made less than 26 hours ahead", () => {
    expect(
      dueReminder({ ...base, createdAtMs: start - 20 * HOUR, nowMs: start - 19 * HOUR }),
    ).toBeNull();
  });
  it("sends the hour-before reminder, once, and never after it has started", () => {
    expect(dueReminder({ ...base, sent24h: true, nowMs: start - 60 * MIN })).toBe("1h");
    expect(dueReminder({ ...base, sent24h: true, sent1h: true, nowMs: start - 60 * MIN })).toBeNull();
    expect(dueReminder({ ...base, nowMs: start - 2 * MIN })).toBeNull();
    expect(dueReminder({ ...base, nowMs: start + 10 * MIN })).toBeNull();
  });

  function fakeStore(booking: ReminderBooking, appointmentStart: string | null) {
    const state = { sent24h: booking.sent24h, sent1h: booking.sent1h, cancelled: false, errors: [] as string[] };
    const store: ReminderStore = {
      listCandidates: async () =>
        state.cancelled ? [] : [{ ...booking, sent24h: state.sent24h, sent1h: state.sent1h }],
      appointmentStart: async () => appointmentStart,
      markCancelled: async () => {
        state.cancelled = true;
      },
      claim: async (_id, kind) => {
        const key = kind === "24h" ? "sent24h" : "sent1h";
        if (state[key]) return false;
        state[key] = true;
        return true;
      },
      release: async (_id, kind, error) => {
        state[kind === "24h" ? "sent24h" : "sent1h"] = false;
        state.errors.push(error);
      },
      noteSuppressed: async () => {},
    };
    return { store, state };
  }
  const booking: ReminderBooking = {
    id: "b1",
    linkTitle: "Intro call",
    durationMin: 30,
    guestName: "Sam",
    guestEmail: "sam@example.com",
    guestTimezone: "America/Regina",
    startsAt: iso(NOW + 60 * MIN),
    createdAt: iso(NOW - 48 * HOUR),
    appointmentId: "a1",
    sent24h: true,
    sent1h: false,
  };

  it("sends one email and does not send it again on the next run", async () => {
    const { store } = fakeStore(booking, booking.startsAt);
    const sent: Array<{ to: string; idempotencyKey: string; templateData: Record<string, unknown> }> = [];
    const send = async (input: (typeof sent)[number]) => {
      sent.push(input);
      return { sent: true };
    };
    expect((await processBookingReminders(store, send, NOW)).sent).toBe(1);
    expect((await processBookingReminders(store, send, NOW + 5 * MIN)).sent).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("sam@example.com");
    expect(sent[0]?.idempotencyKey).toBe("booking-reminder-1h-b1");
    // 13:00 UTC is 7:00 AM in Regina (UTC-6, no daylight time).
    expect(sent[0]?.templateData["whenLabel"]).toBe("Wednesday, December 30 at 7:00 AM (CST)");
  });

  it("retries after a failed send with the same key, so a retry cannot duplicate", async () => {
    const { store, state } = fakeStore(booking, booking.startsAt);
    const keys: string[] = [];
    let attempt = 0;
    const send = async (input: { idempotencyKey: string }) => {
      keys.push(input.idempotencyKey);
      attempt += 1;
      if (attempt === 1) throw new Error("email service unavailable");
      return { sent: true };
    };
    const first = await processBookingReminders(store, send, NOW);
    expect(first.failed).toBe(1);
    expect(state.sent1h).toBe(false);
    const second = await processBookingReminders(store, send, NOW + 5 * MIN);
    expect(second.sent).toBe(1);
    expect(keys).toEqual(["booking-reminder-1h-b1", "booking-reminder-1h-b1"]);
  });

  it("sends nothing and marks the booking cancelled when the host removed it", async () => {
    const { store, state } = fakeStore(booking, null);
    let calls = 0;
    const summary = await processBookingReminders(
      store,
      async () => {
        calls += 1;
        return { sent: true };
      },
      NOW,
    );
    expect(calls).toBe(0);
    expect(summary.cancelled).toBe(1);
    expect(state.cancelled).toBe(true);
  });

  it("records a guest who turned emails off without treating it as a failure", async () => {
    const { store, state } = fakeStore(booking, booking.startsAt);
    const summary = await processBookingReminders(store, async () => ({ sent: false }), NOW);
    expect(summary).toMatchObject({ sent: 0, suppressed: 1, failed: 0 });
    expect(state.sent1h).toBe(true);
  });
});

describe("no-show", () => {
  it("is only offered once a confirmed booking has started", () => {
    expect(canMarkNoShow({ status: "confirmed", startsAtMs: NOW + HOUR, nowMs: NOW })).toEqual({
      ok: false,
      reason: "not-started",
    });
    expect(canMarkNoShow({ status: "confirmed", startsAtMs: NOW - HOUR, nowMs: NOW })).toEqual({ ok: true });
  });
  it("is refused for cancelled, already-marked and old bookings", () => {
    expect(canMarkNoShow({ status: "cancelled", startsAtMs: NOW - HOUR, nowMs: NOW })).toMatchObject({ reason: "cancelled" });
    expect(canMarkNoShow({ status: "no_show", startsAtMs: NOW - HOUR, nowMs: NOW })).toMatchObject({ reason: "already" });
    expect(canMarkNoShow({ status: "confirmed", startsAtMs: NOW - 15 * 24 * HOUR, nowMs: NOW })).toMatchObject({ reason: "too-old" });
  });
});

describe("guest time zone", () => {
  it("shows the same moment in the guest's own zone, labelled", () => {
    const at = "2026-12-31T20:30:00.000Z";
    expect(formatWhenInZone(at, "America/Regina")).toBe("Thursday, December 31 at 2:30 PM (CST)");
    expect(formatWhenInZone(at, "Asia/Tokyo")).toBe("Friday, January 1 at 5:30 AM (GMT+9)");
  });
  it("groups a slot under the guest's calendar day", () => {
    expect(dayKeyInZone("2026-12-31T20:30:00.000Z", "Asia/Tokyo")).toBe("2027-01-01");
    expect(dayKeyInZone("2026-12-31T20:30:00.000Z", "America/Regina")).toBe("2026-12-31");
  });
  it("rejects made-up zones and falls back to UTC", () => {
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(formatWhenInZone("2026-12-31T20:30:00.000Z", "Mars/Olympus")).toContain("8:30 PM");
  });
});

describe("getting-started checklist", () => {
  const none = { calendarConnected: false, workingHoursSet: false, bookingLinkCreated: false };
  const all = { calendarConnected: true, workingHoursSet: true, bookingLinkCreated: true };

  it("shows a new user three unticked steps", () => {
    const view = resolveOnboarding(none, null);
    expect(view).toMatchObject({ visible: true, finished: false, completed: 0, total: 3, record: "first-seen" });
  });
  it("ticks a step from real data and counts progress", () => {
    const view = resolveOnboarding({ ...none, workingHoursSet: true }, { dismissedAt: null, completedAt: null });
    expect(view.completed).toBe(1);
    expect(view.items.find((i) => i.id === "hours")?.done).toBe(true);
    expect(view.items.find((i) => i.id === "calendar")?.done).toBe(false);
  });
  it("never shows it to an established user who already did everything", () => {
    expect(resolveOnboarding(all, null)).toMatchObject({ visible: false, record: "completed-silently" });
  });
  it("shows the finished state once to someone who worked through it, then stays closed", () => {
    expect(resolveOnboarding(all, { dismissedAt: null, completedAt: null })).toMatchObject({ visible: true, finished: true });
    expect(resolveOnboarding(all, { dismissedAt: null, completedAt: "2026-12-30T00:00:00Z" }).visible).toBe(false);
  });
  it("stays hidden once dismissed, even with steps left", () => {
    expect(resolveOnboarding(none, { dismissedAt: "2026-12-30T00:00:00Z", completedAt: null }).visible).toBe(false);
  });
});

describe("shared Google link is owner-only", () => {
  const listed = async (email: string) => email === "owner@example.com";
  it("allows a listed, confirmed email (case-insensitive)", async () => {
    expect(
      await resolveSharedGoogleAccess("u", {
        readIdentity: async () => ({ email: "Owner@Example.com", emailConfirmed: true }),
        isListed: listed,
      }),
    ).toBe(true);
  });
  it("refuses everyone else, unconfirmed emails and unknown users", async () => {
    const check = (identity: { email: string | null; emailConfirmed: boolean } | null) =>
      resolveSharedGoogleAccess("u", { readIdentity: async () => identity, isListed: listed });
    expect(await check({ email: "someone@example.com", emailConfirmed: true })).toBe(false);
    expect(await check({ email: "owner@example.com", emailConfirmed: false })).toBe(false);
    expect(await check(null)).toBe(false);
  });
  it("shows Google as not available instead of 'reconnect needed' for other accounts", () => {
    const rows = deriveSyncCentreRows({
      google: {
        available: false,
        connected: false,
        needsReauth: false,
        lastSyncedAt: null,
        lastError: null,
        minutesSinceSync: null,
        autoSyncEnabled: true,
        selectedCalendars: 1,
        pendingDeletions: 0,
      },
      outlook: {
        connected: false,
        accountLabel: null,
        needsReauth: false,
        revocationPending: false,
        lastSuccessAt: null,
        lastError: null,
        incomplete: false,
        selectedCalendars: 0,
        pendingDeletions: 0,
      },
      device: { nativeAvailable: false, importedItems: 0, calendarCount: 0, lastRefreshedAt: null, error: null },
      email: { gmailConnected: false, outlookConnected: false, lastScanAt: null, lastError: null },
    });
    expect(rows[0]).toMatchObject({ id: "google", state: "unavailable" });
  });
});

describe("Google rate limits are temporary, not a reconnect", () => {
  const quota =
    "Google denied the request (403). Reconnect Google Calendar or check the granted permissions. Quota exceeded for quota metric 'Queries' and limit 'Queries per minute'";
  it("recognises a quota error, including ones recorded before this fix", () => {
    expect(isRateLimitMessage(quota)).toBe(true);
    expect(isRateLimitMessage("Google denied the request (401). invalid_grant")).toBe(false);
  });
  it("does not ask the user to reconnect for a quota error", () => {
    expect(deriveNeedsReauth({ connected: true, everConnected: true, lastError: quota })).toBe(false);
  });
  it("still asks to reconnect when Google really rejected the connection", () => {
    expect(
      deriveNeedsReauth({ connected: true, everConnected: true, lastError: "Google denied the request (401)." }),
    ).toBe(true);
  });
});
