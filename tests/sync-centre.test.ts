import { describe, expect, it } from "vitest";

import {
  deriveSyncCentreRows,
  type DeviceSyncInput,
  type EmailSyncInput,
  type GoogleSyncInput,
  type OutlookSyncInput,
} from "../src/lib/sync-centre";

const SYNCED_AT = "2026-12-17T12:00:00.000Z";

const googleOk: GoogleSyncInput = {
  connected: true,
  needsReauth: false,
  lastSyncedAt: SYNCED_AT,
  lastError: null,
  minutesSinceSync: 5,
  autoSyncEnabled: true,
  selectedCalendars: 2,
  pendingDeletions: 0,
};

const outlookOk: OutlookSyncInput = {
  connected: true,
  accountLabel: "jeff@example.com",
  needsReauth: false,
  revocationPending: false,
  lastSuccessAt: SYNCED_AT,
  lastError: null,
  incomplete: false,
  selectedCalendars: 1,
  pendingDeletions: 0,
};

const deviceWeb: DeviceSyncInput = {
  nativeAvailable: false,
  importedItems: 0,
  calendarCount: 0,
  lastRefreshedAt: null,
  error: null,
};

const emailOk: EmailSyncInput = {
  gmailConnected: true,
  outlookConnected: false,
  lastScanAt: SYNCED_AT,
  lastError: null,
};

function rows(patch: Partial<Parameters<typeof deriveSyncCentreRows>[0]> = {}) {
  return deriveSyncCentreRows({
    google: googleOk,
    outlook: outlookOk,
    device: deviceWeb,
    email: emailOk,
    ...patch,
  });
}

describe("deriveSyncCentreRows", () => {
  it("returns one row per connection in a stable order", () => {
    expect(rows().map((r) => r.id)).toEqual(["google", "outlook", "device", "email"]);
  });

  it("reports healthy connections with last success and no pending work", () => {
    const [google, outlook, , email] = rows();
    expect(google.state).toBe("connected");
    expect(google.lastSuccessAt).toBe(SYNCED_AT);
    expect(google.pending).toBe(0);
    expect(google.pendingLabel).toBe("Nothing queued");
    expect(outlook.state).toBe("connected");
    expect(outlook.detail).toContain("jeff@example.com");
    expect(email.state).toBe("connected");
    expect(email.pending).toBeNull();
  });

  it("never calls a never-connected Google account expired", () => {
    const [google] = rows({
      google: {
        ...googleOk,
        connected: false,
        lastSyncedAt: null,
        minutesSinceSync: null,
        selectedCalendars: 0,
      },
    });
    expect(google.state).toBe("not-connected");
    expect(google.action).toEqual({ kind: "link", label: "Set up Google sync", to: "/setup/sync" });
  });

  it("surfaces Google reauth with a reconnect action ahead of other states", () => {
    const [google] = rows({
      google: { ...googleOk, needsReauth: true, lastError: "401 unauthorized" },
    });
    expect(google.state).toBe("needs-reauth");
    expect(google.action.kind).toBe("google-reconnect");
    expect(google.error).toBe("401 unauthorized");
  });

  it("flags stale Google sync only when automatic sync is on", () => {
    const [stale] = rows({ google: { ...googleOk, minutesSinceSync: 180 } });
    expect(stale.state).toBe("stale");
    const [manual] = rows({
      google: { ...googleOk, minutesSinceSync: 180, autoSyncEnabled: false },
    });
    expect(manual.state).toBe("connected");
    expect(manual.detail).toContain("Automatic background sync is off");
  });

  it("counts queued deletions as pending for Google and Outlook", () => {
    const [google, outlook] = rows({
      google: { ...googleOk, pendingDeletions: 3 },
      outlook: { ...outlookOk, pendingDeletions: 1 },
    });
    expect(google.pending).toBe(3);
    expect(google.pendingLabel).toBe("3 deletions queued to push");
    expect(outlook.pendingLabel).toBe("1 deletion queued to push");
  });

  it("routes Outlook reauth to the Outlook setup screen", () => {
    const [, outlook] = rows({
      outlook: { ...outlookOk, needsReauth: true, lastError: "401 renew" },
    });
    expect(outlook.state).toBe("needs-reauth");
    expect(outlook.action).toEqual({
      kind: "link",
      label: "Reconnect Outlook",
      to: "/setup/outlook",
    });
  });

  it("distinguishes incomplete Outlook sync from a hard error", () => {
    const [, outlook] = rows({ outlook: { ...outlookOk, incomplete: true } });
    expect(outlook.state).toBe("error");
    expect(outlook.stateLabel).toBe("Sync incomplete");
    expect(outlook.action.kind).toBe("outlook-sync");
  });

  it("marks device calendars app-only on the web and imported in the app", () => {
    const [, , web] = rows();
    expect(web.state).toBe("unavailable");
    expect(web.pending).toBeNull();

    const [, , native] = rows({
      device: {
        nativeAvailable: true,
        importedItems: 12,
        calendarCount: 2,
        lastRefreshedAt: SYNCED_AT,
        error: null,
      },
    });
    expect(native.state).toBe("connected");
    expect(native.lastSuccessAt).toBe(SYNCED_AT);
    expect(native.detail).toContain("12 events from 2 device calendars");
  });

  it("treats email as connected via either Gmail or Outlook mail", () => {
    const [, , , outlookOnly] = rows({
      email: { gmailConnected: false, outlookConnected: true, lastScanAt: null, lastError: null },
    });
    expect(outlookOnly.state).toBe("awaiting-first-sync");

    const [, , , none] = rows({
      email: { gmailConnected: false, outlookConnected: false, lastScanAt: null, lastError: null },
    });
    expect(none.state).toBe("not-connected");
    expect(none.action.to).toBe("/setup/gmail");
  });

  it("surfaces an email scan error with the inbox as the repair path", () => {
    const [, , , email] = rows({ email: { ...emailOk, lastError: "Gateway 502" } });
    expect(email.state).toBe("error");
    expect(email.error).toBe("Gateway 502");
    expect(email.action.to).toBe("/inbox");
  });
});
