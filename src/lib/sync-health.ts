/**
 * Pure rules for the sync status indicator and automatic retry.
 *
 * Honesty rules:
 * - The state comes only from real sync records (last successful sync,
 *   current error, reconnect-needed) plus whether a sync is running now.
 * - "Synced" needs a recorded successful sync. A failure never refreshes
 *   the last-sync time.
 * - Nothing here hides a problem: a state only improves when the records do.
 */

export type SyncHealthState =
  | "synced"
  | "syncing"
  | "stale"
  | "failed"
  | "reconnect"
  | "waiting"
  | "not-connected";

export const STALE_AFTER_MINUTES = 60;

/** Backoff after consecutive failures: 1, 2, 4, 8, 15, then 30 minutes. */
const BACKOFF_MINUTES = [1, 2, 4, 8, 15, 30] as const;

export function retryDelayMs(consecutiveFailures: number): number {
  const index = Math.min(BACKOFF_MINUTES.length, Math.max(1, Math.floor(consecutiveFailures))) - 1;
  return (BACKOFF_MINUTES[index] ?? 30) * 60_000;
}

export type ConnectionHealthInput = {
  connected: boolean;
  needsReauth: boolean;
  /** Current unresolved error, already cleared by any later success. */
  lastError: string | null;
  /** Last successful sync (ISO) or null. */
  lastSuccessAt: string | null;
  /** False when the user turned automatic sync off (never "stale" then). */
  autoSync: boolean;
  syncing: boolean;
  nowMs: number;
};

export function deriveConnectionHealth(input: ConnectionHealthInput): SyncHealthState {
  if (!input.connected) return input.needsReauth ? "reconnect" : "not-connected";
  if (input.needsReauth) return "reconnect";
  if (input.syncing) return "syncing";
  if (input.lastError) return "failed";
  if (!input.lastSuccessAt) return "waiting";
  const successMs = Date.parse(input.lastSuccessAt);
  if (!Number.isFinite(successMs)) return "waiting";
  if (input.autoSync && input.nowMs - successMs > STALE_AFTER_MINUTES * 60_000) return "stale";
  return "synced";
}

const SEVERITY: Record<SyncHealthState, number> = {
  reconnect: 6,
  failed: 5,
  stale: 4,
  syncing: 3,
  waiting: 2,
  synced: 1,
  "not-connected": 0,
};

/** The single state shown on the indicator: the most serious one. */
export function overallHealth(states: SyncHealthState[]): SyncHealthState {
  return states.reduce<SyncHealthState>(
    (worst, state) => (SEVERITY[state] > SEVERITY[worst] ? state : worst),
    "not-connected",
  );
}

export const HEALTH_LABEL: Record<SyncHealthState, string> = {
  synced: "Synced",
  syncing: "Syncing…",
  stale: "Out of date",
  failed: "Sync failed",
  reconnect: "Reconnect needed",
  waiting: "Waiting for first sync",
  "not-connected": "Not connected",
};

export function isProblem(state: SyncHealthState): boolean {
  return state === "stale" || state === "failed" || state === "reconnect";
}

/** "just now", "3 min ago", "2 h ago", "4 d ago" — never a future time. */
export function relativeTime(iso: string | null, nowMs: number): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const minutes = Math.max(0, Math.round((nowMs - at) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export function untilLabel(atMs: number | null, nowMs: number): string | null {
  if (atMs === null) return null;
  const seconds = Math.max(0, Math.round((atMs - nowMs) / 1000));
  if (seconds < 60) return "in under a minute";
  const minutes = Math.round(seconds / 60);
  return `in ${minutes} min`;
}

export type AutoSyncInput = {
  connected: boolean;
  needsReauth: boolean;
  autoSync: boolean;
  hasCalendars: boolean;
  lastSuccessAt: string | null;
  /** A recorded error is waiting to be retried. */
  hasError: boolean;
  /** Do not sync again while the last success is newer than this. */
  freshForMs: number;
  consecutiveFailures: number;
  nextRetryAtMs: number | null;
  syncing: boolean;
  online: boolean;
  nowMs: number;
};

/**
 * Should a background sync start now? Never while one runs, while offline,
 * when the user must reconnect first (retrying cannot help), or before the
 * backoff time after a failure.
 */
export function shouldAutoSync(input: AutoSyncInput): boolean {
  if (input.syncing || !input.online) return false;
  if (!input.connected || input.needsReauth || !input.autoSync || !input.hasCalendars) return false;
  if (input.consecutiveFailures > 0) {
    return input.nextRetryAtMs === null || input.nowMs >= input.nextRetryAtMs;
  }
  if (input.hasError || !input.lastSuccessAt) return true;
  const successMs = Date.parse(input.lastSuccessAt);
  if (!Number.isFinite(successMs)) return true;
  return input.nowMs - successMs >= input.freshForMs;
}
