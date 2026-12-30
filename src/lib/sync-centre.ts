/**
 * Pure derivation of the unified Sync centre rows.
 *
 * One row per connection (Google Calendar, Outlook, device calendars,
 * email Smart Inbox) so settings can show state, last successful sync,
 * current error, pending work, and the reauth/repair action in one place
 * instead of four separate setup screens. Kept free of server/React
 * imports so the state rules are unit testable.
 *
 * Honesty rules:
 * - "Last sync" is always the last *successful* sync/scan/refresh, never
 *   an attempt.
 * - Pending counts are only shown where a real queue exists (queued
 *   calendar deletions). Where nothing is queued or counted, the row says
 *   so instead of inventing a number.
 * - A connection that was never set up is "Not connected", never
 *   "expired" — reauth only applies once a connection exists or existed.
 */

export type SyncConnectionId = "google" | "outlook" | "device" | "email";

export type SyncConnectionState =
  | "connected"
  | "stale"
  | "error"
  | "needs-reauth"
  | "awaiting-first-sync"
  | "not-connected"
  | "unavailable";

export type SyncCentreAction = {
  kind: "google-reconnect" | "google-sync" | "outlook-sync" | "link";
  label: string;
  /** Route for link actions. */
  to?: "/calendar-import" | "/setup/sync" | "/setup/outlook" | "/setup/device-calendar" | "/setup/gmail" | "/inbox";
};

export type SyncCentreRow = {
  id: SyncConnectionId;
  label: string;
  state: SyncConnectionState;
  stateLabel: string;
  /** Last successful sync/scan/refresh (ISO), or null if never. */
  lastSuccessAt: string | null;
  /** Current unresolved error, if any. */
  error: string | null;
  /** Queued work count where a real queue exists, else null. */
  pending: number | null;
  pendingLabel: string;
  detail: string;
  action: SyncCentreAction;
};

export type GoogleSyncInput = {
  /** False when the shared Google connection is not offered to this account. */
  available?: boolean;
  connected: boolean;
  needsReauth: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  minutesSinceSync: number | null;
  autoSyncEnabled: boolean;
  selectedCalendars: number;
  pendingDeletions: number;
};

export type OutlookSyncInput = {
  connected: boolean;
  accountLabel: string | null;
  needsReauth: boolean;
  revocationPending: boolean;
  lastSuccessAt: string | null;
  lastError: string | null;
  incomplete: boolean;
  selectedCalendars: number;
  pendingDeletions: number;
};

export type DeviceSyncInput = {
  /** True only inside the installed native app. */
  nativeAvailable: boolean;
  importedItems: number;
  calendarCount: number;
  lastRefreshedAt: string | null;
  error: string | null;
};

export type EmailSyncInput = {
  gmailConnected: boolean;
  outlookConnected: boolean;
  lastScanAt: string | null;
  lastError: string | null;
};

const STALE_MINUTES = 60;

function pendingDeletionsLabel(count: number): string {
  if (count <= 0) return "Nothing queued";
  return `${count} deletion${count === 1 ? "" : "s"} queued to push`;
}

function googleRow(input: GoogleSyncInput): SyncCentreRow {
  const base = {
    id: "google" as const,
    label: "Google Calendar",
    lastSuccessAt: input.lastSyncedAt,
    error: input.lastError,
    pending: input.pendingDeletions,
    pendingLabel: pendingDeletionsLabel(input.pendingDeletions),
  };

  if (input.available === false) {
    return {
      ...base,
      lastSuccessAt: null,
      error: null,
      pending: null,
      pendingLabel: "Nothing queued",
      state: "unavailable",
      stateLabel: "Not available yet",
      detail:
        "Google Calendar can't be connected to your account yet. Outlook, phone calendars and calendar files work today.",
      action: { kind: "link", label: "Import a calendar file", to: "/calendar-import" },
    };
  }
  if (input.needsReauth) {
    return {
      ...base,
      state: "needs-reauth",
      stateLabel: "Reconnect needed",
      detail: "Google authorization expired or was revoked. Reconnect to resume two-way sync.",
      action: { kind: "google-reconnect", label: "Reconnect & sync" },
    };
  }
  if (!input.connected && !input.lastSyncedAt) {
    return {
      ...base,
      state: "not-connected",
      stateLabel: "Not connected",
      detail: "Connect Google Calendar to pull events in and push your changes back.",
      action: { kind: "link", label: "Set up Google sync", to: "/setup/sync" },
    };
  }
  if (input.lastError) {
    return {
      ...base,
      state: "error",
      stateLabel: "Sync problem",
      detail: "The last sync ran into a problem. Retry, or reconnect if it keeps failing.",
      action: { kind: "google-sync", label: "Retry sync now" },
    };
  }
  if (!input.lastSyncedAt) {
    return {
      ...base,
      state: "awaiting-first-sync",
      stateLabel: "Awaiting first sync",
      detail:
        input.selectedCalendars === 0
          ? "No calendars selected yet — pick at least one to start syncing."
          : "Connected, but no successful sync has been recorded yet.",
      action:
        input.selectedCalendars === 0
          ? { kind: "link", label: "Choose calendars", to: "/setup/sync" }
          : { kind: "google-sync", label: "Sync now" },
    };
  }
  const stale =
    input.autoSyncEnabled &&
    input.minutesSinceSync !== null &&
    input.minutesSinceSync > STALE_MINUTES;
  if (stale) {
    return {
      ...base,
      state: "stale",
      stateLabel: "Hasn't synced in a while",
      detail: `Automatic sync is on, but the last successful sync was ${input.minutesSinceSync} minutes ago.`,
      action: { kind: "google-sync", label: "Sync now" },
    };
  }
  return {
    ...base,
    state: "connected",
    stateLabel: "Connected",
    detail: input.autoSyncEnabled
      ? "Two-way sync is on and healthy."
      : "Connected. Automatic background sync is off — sync manually when you need it.",
    action: { kind: "google-sync", label: "Sync now" },
  };
}

function outlookRow(input: OutlookSyncInput): SyncCentreRow {
  const base = {
    id: "outlook" as const,
    label: "Microsoft Outlook",
    lastSuccessAt: input.lastSuccessAt,
    error: input.lastError,
    pending: input.pendingDeletions,
    pendingLabel: pendingDeletionsLabel(input.pendingDeletions),
  };

  if (!input.connected) {
    return {
      ...base,
      state: input.revocationPending ? "error" : "not-connected",
      stateLabel: input.revocationPending ? "Disconnect unfinished" : "Not connected",
      detail: input.revocationPending
        ? "A previous disconnect could not be confirmed with Microsoft. Open Outlook setup to finish it."
        : "Connect Outlook to sync Microsoft calendars and mail suggestions.",
      action: { kind: "link", label: "Set up Outlook", to: "/setup/outlook" },
    };
  }
  if (input.needsReauth) {
    return {
      ...base,
      state: "needs-reauth",
      stateLabel: "Reconnect needed",
      detail: "Microsoft rejected the saved connection. Reconnect to resume sync.",
      action: { kind: "link", label: "Reconnect Outlook", to: "/setup/outlook" },
    };
  }
  if (input.lastError || input.incomplete) {
    return {
      ...base,
      state: "error",
      stateLabel: input.incomplete && !input.lastError ? "Sync incomplete" : "Sync problem",
      detail: input.incomplete
        ? "The last Outlook sync did not finish every calendar. Run it again to complete."
        : "The last Outlook sync ran into a problem.",
      action: { kind: "outlook-sync", label: "Retry sync now" },
    };
  }
  if (!input.lastSuccessAt) {
    return {
      ...base,
      state: "awaiting-first-sync",
      stateLabel: "Awaiting first sync",
      detail:
        input.selectedCalendars === 0
          ? "Connected, but no Outlook calendars are selected yet."
          : "Connected, but no successful sync has been recorded yet.",
      action:
        input.selectedCalendars === 0
          ? { kind: "link", label: "Choose calendars", to: "/setup/outlook" }
          : { kind: "outlook-sync", label: "Sync now" },
    };
  }
  return {
    ...base,
    state: "connected",
    stateLabel: "Connected",
    detail: input.accountLabel
      ? `Syncing ${input.selectedCalendars} calendar${input.selectedCalendars === 1 ? "" : "s"} for ${input.accountLabel}.`
      : `Syncing ${input.selectedCalendars} calendar${input.selectedCalendars === 1 ? "" : "s"}.`,
    action: { kind: "outlook-sync", label: "Sync now" },
  };
}

function deviceRow(input: DeviceSyncInput): SyncCentreRow {
  const base = {
    id: "device" as const,
    label: "Device calendars",
    lastSuccessAt: input.lastRefreshedAt,
    error: input.error,
    pending: null,
    pendingLabel: "Read-only — nothing is pushed back",
  };

  if (!input.nativeAvailable) {
    return {
      ...base,
      state: "unavailable",
      stateLabel: "App only",
      detail:
        "Phone calendars can only be read inside the installed Chronos-V app. Copies already imported stay in your timeline.",
      action: { kind: "link", label: "Device calendar setup", to: "/setup/device-calendar" },
    };
  }
  if (input.error) {
    return {
      ...base,
      state: "error",
      stateLabel: "Couldn't read status",
      detail: "Chronos-V could not check this device's imported calendars.",
      action: { kind: "link", label: "Open device setup", to: "/setup/device-calendar" },
    };
  }
  if (input.importedItems === 0) {
    return {
      ...base,
      state: "not-connected",
      stateLabel: "Nothing imported",
      detail: "Choose phone calendars and approve a read-only preview to import copies.",
      action: { kind: "link", label: "Choose device calendars", to: "/setup/device-calendar" },
    };
  }
  return {
    ...base,
    state: "connected",
    stateLabel: "Imported",
    detail: `${input.importedItems} event${input.importedItems === 1 ? "" : "s"} from ${input.calendarCount} device calendar${input.calendarCount === 1 ? "" : "s"}, refreshed only when you approve a new preview.`,
    action: { kind: "link", label: "Refresh device calendars", to: "/setup/device-calendar" },
  };
}

function emailRow(input: EmailSyncInput): SyncCentreRow {
  const sources = [
    input.gmailConnected ? "Gmail" : null,
    input.outlookConnected ? "Outlook mail" : null,
  ].filter(Boolean);
  const base = {
    id: "email" as const,
    label: "Email Smart Inbox",
    lastSuccessAt: input.lastScanAt,
    error: input.lastError,
    pending: null,
    pendingLabel: "Suggestions wait for your review after each scan",
  };

  if (sources.length === 0) {
    return {
      ...base,
      state: "not-connected",
      stateLabel: "Not connected",
      detail:
        "Connect Gmail or Outlook mail so Chronos-V can spot appointments, deliveries, and deadlines.",
      action: { kind: "link", label: "Set up Smart Inbox", to: "/setup/gmail" },
    };
  }
  if (input.lastError) {
    return {
      ...base,
      state: "error",
      stateLabel: "Scan problem",
      detail: `The last ${sources.join(" / ")} scan ran into a problem. Open the inbox to try again.`,
      action: { kind: "link", label: "Open Smart Inbox", to: "/inbox" },
    };
  }
  if (!input.lastScanAt) {
    return {
      ...base,
      state: "awaiting-first-sync",
      stateLabel: "Awaiting first scan",
      detail: `${sources.join(" and ")} connected. Run a scan to find schedule suggestions.`,
      action: { kind: "link", label: "Scan inbox", to: "/inbox" },
    };
  }
  return {
    ...base,
    state: "connected",
    stateLabel: "Connected",
    detail: `Scanning ${sources.join(" and ")} for appointments, deliveries, and deadlines. Nothing is added without your approval.`,
    action: { kind: "link", label: "Scan inbox", to: "/inbox" },
  };
}

export function deriveSyncCentreRows(input: {
  google: GoogleSyncInput;
  outlook: OutlookSyncInput;
  device: DeviceSyncInput;
  email: EmailSyncInput;
}): SyncCentreRow[] {
  return [
    googleRow(input.google),
    outlookRow(input.outlook),
    deviceRow(input.device),
    emailRow(input.email),
  ];
}
