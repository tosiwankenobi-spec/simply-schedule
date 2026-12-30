import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getSyncStatus,
  reconnectCalendarSync,
  syncGoogleCalendar,
  type SyncResult,
  type SyncStatus,
} from "@/lib/calendar.functions";
import {
  getOutlookStatus,
  syncOutlookNow,
  type OutlookStatus,
  type OutlookSyncResult,
} from "@/lib/outlook.functions";
import {
  deriveConnectionHealth,
  overallHealth,
  retryDelayMs,
  shouldAutoSync,
  type SyncHealthState,
} from "@/lib/sync-health";

type ProviderId = "google" | "outlook";

type RunState = {
  syncing: boolean;
  /** Consecutive failed runs since the last success. */
  failures: number;
  /** When the next automatic retry is due (ms), after a failure. */
  nextRetryAt: number | null;
  /** When the last run finished (ms). */
  lastRunAt: number | null;
};

const IDLE: RunState = { syncing: false, failures: 0, nextRetryAt: null, lastRunAt: null };
/** Never start two background runs for one connection within a minute. */
const MIN_GAP_MS = 60_000;
const TICK_MS = 30_000;
const GOOGLE_FRESH_MS = 5 * 60_000;
const OUTLOOK_FRESH_MS = 15 * 60_000;

export type SyncConnectionView = {
  id: ProviderId;
  label: string;
  state: SyncHealthState;
  /** The recorded state, ignoring a sync that is running right now. */
  settled: SyncHealthState;
  lastSuccessAt: string | null;
  error: string | null;
  run: RunState;
};

type SyncContextValue = {
  nowMs: number;
  overall: SyncHealthState;
  connections: SyncConnectionView[];
  google: SyncStatus | undefined;
  outlook: OutlookStatus | undefined;
  /** Runs a Google sync now (shared lock with the background loop). */
  runGoogle: (opts?: { reconnect?: boolean }) => Promise<SyncResult>;
  runOutlook: () => Promise<OutlookSyncResult>;
};

const SyncContext = createContext<SyncContextValue | null>(null);

export function useSync(): SyncContextValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error("useSync must be used inside SyncProvider");
  return value;
}

/**
 * One background sync loop for the whole signed-in app (it used to run only
 * on the timeline page, so every other page showed a stale warning that
 * nothing was fixing). Retries failures with backoff, never retries when a
 * reconnect is needed, and exposes the real state for the indicator.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [runs, setRuns] = useState<Record<ProviderId, RunState>>({ google: IDLE, outlook: IDLE });
  const runsRef = useRef(runs);
  runsRef.current = runs;
  const inFlight = useRef<{ google: Promise<SyncResult> | null; outlook: Promise<OutlookSyncResult> | null }>({
    google: null,
    outlook: null,
  });

  const google = useQuery({
    queryKey: ["sync-status"],
    queryFn: () => getSyncStatus(),
    refetchInterval: 5 * 60_000,
  });
  const outlook = useQuery({
    queryKey: ["outlook", "status"],
    queryFn: () => getOutlookStatus(),
    retry: false,
    refetchInterval: 5 * 60_000,
  });

  const patchRun = useCallback((id: ProviderId, patch: Partial<RunState>) => {
    setRuns((prev) => {
      const next = { ...prev, [id]: { ...prev[id], ...patch } };
      runsRef.current = next;
      return next;
    });
  }, []);

  const settle = useCallback(
    (id: ProviderId, ok: boolean) => {
      const failures = ok ? 0 : runsRef.current[id].failures + 1;
      patchRun(id, {
        syncing: false,
        failures,
        nextRetryAt: ok ? null : Date.now() + retryDelayMs(failures),
        lastRunAt: Date.now(),
      });
      void qc.invalidateQueries({ queryKey: ["sync-status"] });
      void qc.invalidateQueries({ queryKey: ["outlook", "status"] });
      void qc.invalidateQueries({ queryKey: ["appointments"] });
      void qc.invalidateQueries({ queryKey: ["schedule-hub"] });
      void qc.invalidateQueries({ queryKey: ["day-replan-preview"] });
    },
    [patchRun, qc],
  );

  const runGoogle = useCallback(
    (opts?: { reconnect?: boolean }) => {
      if (inFlight.current.google) return inFlight.current.google;
      patchRun("google", { syncing: true });
      const promise = (opts?.reconnect ? reconnectCalendarSync() : syncGoogleCalendar())
        .then((result) => {
          settle("google", result.errors.length === 0);
          return result;
        })
        .catch((error: unknown) => {
          settle("google", false);
          throw error;
        })
        .finally(() => {
          inFlight.current.google = null;
        });
      inFlight.current.google = promise;
      return promise;
    },
    [patchRun, settle],
  );

  const runOutlook = useCallback(() => {
    if (inFlight.current.outlook) return inFlight.current.outlook;
    patchRun("outlook", { syncing: true });
    const promise = syncOutlookNow()
      .then((result) => {
        settle("outlook", result.ok && result.complete && result.errors.length === 0);
        return result;
      })
      .catch((error: unknown) => {
        settle("outlook", false);
        throw error;
      })
      .finally(() => {
        inFlight.current.outlook = null;
      });
    inFlight.current.outlook = promise;
    return promise;
  }, [patchRun, settle]);

  const g = google.data;
  const o = outlook.data;

  const maybeAuto = useCallback(() => {
    const now = Date.now();
    const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
    if (g) {
      const run = runsRef.current.google;
      if (
        !(run.lastRunAt && now - run.lastRunAt < MIN_GAP_MS) &&
        shouldAutoSync({
          connected: g.connected,
          needsReauth: g.needsReauth,
          autoSync: g.settings.auto_sync_enabled,
          hasCalendars: g.settings.selected_calendar_ids.length > 0,
          lastSuccessAt: g.lastSyncedAt,
          hasError: Boolean(g.lastError),
          freshForMs: GOOGLE_FRESH_MS,
          consecutiveFailures: run.failures,
          nextRetryAtMs: run.nextRetryAt,
          syncing: run.syncing,
          online,
          nowMs: now,
        })
      ) {
        void runGoogle().catch(() => {
          /* shown by the indicator; retried with backoff */
        });
      }
    }
    if (o) {
      const run = runsRef.current.outlook;
      if (
        !(run.lastRunAt && now - run.lastRunAt < MIN_GAP_MS) &&
        shouldAutoSync({
          connected: o.connected,
          needsReauth: o.needsReauth,
          autoSync: true,
          hasCalendars: o.selectedCalendars > 0,
          lastSuccessAt: o.lastSuccessAt,
          hasError: Boolean(o.lastError) || o.incomplete,
          freshForMs: OUTLOOK_FRESH_MS,
          consecutiveFailures: run.failures,
          nextRetryAtMs: run.nextRetryAt,
          syncing: run.syncing,
          online,
          nowMs: now,
        })
      ) {
        void runOutlook().catch(() => {
          /* shown by the indicator; retried with backoff */
        });
      }
    }
  }, [g, o, runGoogle, runOutlook]);

  // Re-evaluate whenever the recorded status changes (for example right
  // after a reconnect), on a timer, and when the tab or network comes back.
  useEffect(() => {
    maybeAuto();
    const tick = window.setInterval(() => {
      setNowMs(Date.now());
      maybeAuto();
    }, TICK_MS);
    const wake = () => {
      setNowMs(Date.now());
      maybeAuto();
    };
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
    };
  }, [maybeAuto]);

  const value = useMemo<SyncContextValue>(() => {
    const connections: SyncConnectionView[] = [];
    if (g && (g.connected || g.needsReauth)) {
      connections.push({
        id: "google",
        label: "Google Calendar",
        state: deriveConnectionHealth({
          connected: g.connected,
          needsReauth: g.needsReauth,
          lastError: g.lastError,
          lastSuccessAt: g.lastSyncedAt,
          autoSync: g.settings.auto_sync_enabled,
          syncing: runs.google.syncing,
          nowMs,
        }),        settled: deriveConnectionHealth({
          connected: g.connected,
          needsReauth: g.needsReauth,
          lastError: g.lastError,
          lastSuccessAt: g.lastSyncedAt,
          autoSync: g.settings.auto_sync_enabled,
          syncing: false,
          nowMs,
        }),
        lastSuccessAt: g.lastSyncedAt,
        error: g.lastError,
        run: runs.google,
      });
    }
    if (o?.connected) {
      connections.push({
        id: "outlook",
        label: "Microsoft Outlook",
        state: deriveConnectionHealth({
          connected: true,
          needsReauth: o.needsReauth,
          lastError: o.lastError ?? (o.incomplete ? "The last Outlook sync did not finish." : null),
          lastSuccessAt: o.lastSuccessAt,
          autoSync: o.selectedCalendars > 0,
          syncing: runs.outlook.syncing,
          nowMs,
        }),        settled: deriveConnectionHealth({
          connected: true,
          needsReauth: o.needsReauth,
          lastError: o.lastError ?? (o.incomplete ? "The last Outlook sync did not finish." : null),
          lastSuccessAt: o.lastSuccessAt,
          autoSync: o.selectedCalendars > 0,
          syncing: false,
          nowMs,
        }),
        lastSuccessAt: o.lastSuccessAt,
        error: o.lastError,
        run: runs.outlook,
      });
    }
    return {
      nowMs,
      overall: overallHealth(connections.map((c) => c.state)),
      connections,
      google: g,
      outlook: o,
      runGoogle,
      runOutlook,
    };
  }, [g, o, runs, nowMs, runGoogle, runOutlook]);

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
