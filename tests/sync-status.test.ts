import { describe, expect, it } from "vitest";

import { buildSyncStateRow, deriveNeedsReauth, resolveSyncLastError } from "../src/lib/sync-status";

const SYNCED_AT = "2026-12-17T12:00:00.000Z";

describe("resolveSyncLastError", () => {
  it("clears a log error that predates the last successful sync (banner recovery)", () => {
    expect(
      resolveSyncLastError({
        stateErrors: [null],
        log: [
          { level: "info", message: "Sync finished", created_at: "2026-12-17T12:00:01.000Z" },
          {
            level: "error",
            message: "Google denied the request (401)",
            created_at: "2026-12-17T11:00:00.000Z",
          },
        ],
        lastSyncedAt: SYNCED_AT,
      }),
    ).toBeNull();
  });

  it("still surfaces a log error from after the last successful sync", () => {
    expect(
      resolveSyncLastError({
        stateErrors: [null],
        log: [
          {
            level: "error",
            message: "Push failed",
            created_at: "2026-12-17T12:05:00.000Z",
          },
        ],
        lastSyncedAt: SYNCED_AT,
      }),
    ).toBe("Push failed");
  });

  it("surfaces a log error when nothing has ever synced", () => {
    expect(
      resolveSyncLastError({
        stateErrors: [],
        log: [{ level: "error", message: "Boom", created_at: SYNCED_AT }],
        lastSyncedAt: null,
      }),
    ).toBe("Boom");
  });

  it("prefers a current per-calendar state error over log history", () => {
    expect(
      resolveSyncLastError({
        stateErrors: [null, "Calendar not found"],
        log: [{ level: "error", message: "Old", created_at: "2026-12-17T11:00:00.000Z" }],
        lastSyncedAt: SYNCED_AT,
      }),
    ).toBe("Calendar not found");
  });

  it("returns null with no errors", () => {
    expect(
      resolveSyncLastError({ stateErrors: [null], log: [], lastSyncedAt: SYNCED_AT }),
    ).toBeNull();
  });
});

describe("deriveNeedsReauth", () => {
  it("never flags a user who never connected", () => {
    expect(deriveNeedsReauth({ connected: false, everConnected: false, lastError: null })).toBe(
      false,
    );
    expect(
      deriveNeedsReauth({ connected: false, everConnected: false, lastError: "401 denied" }),
    ).toBe(false);
  });

  it("flags a previously connected user whose connector key is gone", () => {
    expect(deriveNeedsReauth({ connected: false, everConnected: true, lastError: null })).toBe(
      true,
    );
  });

  it("flags auth rejections while connected, but not read-only calendars", () => {
    expect(
      deriveNeedsReauth({
        connected: true,
        everConnected: true,
        lastError: "Google denied the request (401). Reconnect Google Calendar",
      }),
    ).toBe(true);
    expect(
      deriveNeedsReauth({
        connected: true,
        everConnected: true,
        lastError: "That Google calendar is read-only (403)",
      }),
    ).toBe(false);
    expect(deriveNeedsReauth({ connected: true, everConnected: true, lastError: null })).toBe(
      false,
    );
    expect(
      deriveNeedsReauth({ connected: true, everConnected: true, lastError: "Network timeout" }),
    ).toBe(false);
  });
});

describe("buildSyncStateRow", () => {
  const base = { userId: "u1", calendarId: "primary", provider: "google_calendar:primary" };
  const now = new Date(SYNCED_AT);

  it("stamps last_synced_at only on a marked success", () => {
    expect(
      buildSyncStateRow({ ...base, patch: { last_error: null }, markSynced: true, now }),
    ).toMatchObject({ last_synced_at: SYNCED_AT, last_error: null });
  });

  it("does not refresh last_synced_at on an error attempt", () => {
    const row = buildSyncStateRow({ ...base, patch: { last_error: "401" }, now });
    expect(row).not.toHaveProperty("last_synced_at");
    expect(row.last_error).toBe("401");
  });

  it("does not refresh last_synced_at on a sync-token reset", () => {
    const row = buildSyncStateRow({ ...base, patch: { sync_token: null }, now });
    expect(row).not.toHaveProperty("last_synced_at");
  });
});
