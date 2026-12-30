/**
 * Pure derivation of the Google Calendar sync banner state.
 *
 * Kept separate from calendar.server.ts so the recovery rules are unit
 * testable without Supabase or environment access:
 *
 * - A log error from before the last successful sync is history, not a
 *   current problem. Surfacing it forever left the banner stuck on after
 *   sync had already recovered.
 * - `last_synced_at` records the last *successful* sync, never an attempt,
 *   so a failed run cannot masquerade as a fresh sync.
 * - A user who never connected Google Calendar must not be told their
 *   authorization "expired" — reauth only applies once a connection exists
 *   (or existed, if the connector key has since gone away).
 */

export type SyncLogEntry = {
  level: string;
  message: string;
  created_at: string;
};

const AUTH_HINT = /\b(401|403)\b|denied|invalid_grant|unauthori[sz]ed|reconnect|permission/i;

export function isReadOnlyCalendarMessage(msg: string): boolean {
  return /read[- ]only|forbiddenForNonOrganizer|cannot change this event|insufficient permissions for the specified calendar/i.test(
    msg,
  );
}

/**
 * Google answers "too many requests" with 403 as well as 429 ("Quota
 * exceeded", "rateLimitExceeded"). That is temporary: it must be retried,
 * never shown as "reconnect needed" — reconnecting cannot fix it, and the
 * reconnect state pauses automatic retries.
 */
export function isRateLimitMessage(msg: string): boolean {
  return /quota exceeded|rate[- ]?limit|too many requests|limiting how often/i.test(msg);
}

/**
 * The error the banner should show, if any. A per-calendar state error is
 * current by construction (a successful pull clears it). A log error only
 * counts when it happened after the last successful sync; anything older
 * was superseded by that recovery.
 */
export function resolveSyncLastError(input: {
  stateErrors: Array<string | null | undefined>;
  log: SyncLogEntry[];
  lastSyncedAt: string | null;
}): string | null {
  const stateError = input.stateErrors.find(Boolean) ?? null;
  if (stateError) return stateError;

  const logError = input.log.find((entry) => entry.level === "error");
  if (!logError) return null;
  if (!input.lastSyncedAt) return logError.message;

  const errorAt = Date.parse(logError.created_at);
  const syncedAt = Date.parse(input.lastSyncedAt);
  if (Number.isFinite(errorAt) && Number.isFinite(syncedAt) && errorAt <= syncedAt) {
    return null;
  }
  return logError.message;
}

/**
 * True only when Google rejected credentials for a connection that exists
 * now or existed before. Never-connected users (no connector key, no sync
 * state) get no reauth banner.
 */
export function deriveNeedsReauth(input: {
  connected: boolean;
  everConnected: boolean;
  lastError: string | null;
}): boolean {
  if (!input.connected) return input.everConnected;
  if (!input.lastError) return false;
  return (
    AUTH_HINT.test(input.lastError) &&
    !isReadOnlyCalendarMessage(input.lastError) &&
    !isRateLimitMessage(input.lastError)
  );
}

export type SyncStatePatch = {
  sync_token?: string | null;
  pages_synced?: number;
  events_seen?: number;
  last_error?: string | null;
};

/**
 * Build the sync_state upsert row. `last_synced_at` is stamped only when
 * the caller marks a successful sync; error/token-reset writes leave the
 * previous success time untouched instead of refreshing it.
 */
export function buildSyncStateRow(input: {
  userId: string;
  calendarId: string;
  provider: string;
  patch: SyncStatePatch;
  markSynced?: boolean;
  now?: Date;
}): Record<string, unknown> {
  return {
    user_id: input.userId,
    provider: input.provider,
    calendar_id: input.calendarId,
    ...(input.markSynced ? { last_synced_at: (input.now ?? new Date()).toISOString() } : {}),
    ...input.patch,
  };
}
