import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Clock3,
  Mail,
  PlugZap,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { getSyncStatus, reconnectCalendarSync, syncGoogleCalendar } from "@/lib/calendar.functions";
import { getOutlookStatus, syncOutlookNow } from "@/lib/outlook.functions";
import { getNativeDeviceCalendarStatus } from "@/lib/device-calendar.functions";
import {
  isNativeDeviceCalendarAvailable,
  loadDeviceCalendarPreferences,
} from "@/lib/device-calendar";
import { supabase } from "@/integrations/supabase/client";
import {
  deriveSyncCentreRows,
  type SyncCentreAction,
  type SyncCentreRow,
  type SyncConnectionId,
  type SyncConnectionState,
} from "@/lib/sync-centre";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ICONS: Record<SyncConnectionId, typeof CalendarRange> = {
  google: CalendarRange,
  outlook: CalendarRange,
  device: Smartphone,
  email: Mail,
};

const STATE_STYLES: Record<SyncConnectionState, string> = {
  connected: "border-accent/40 bg-accent/5",
  stale: "border-amber-500/40 bg-amber-500/5",
  error: "border-destructive/40 bg-destructive/5",
  "needs-reauth": "border-destructive/40 bg-destructive/5",
  "awaiting-first-sync": "border-amber-500/30 bg-amber-500/5",
  "not-connected": "border-border/70 bg-card/60",
  unavailable: "border-border/70 bg-card/60",
};

function lastSuccessLabel(iso: string | null): string {
  if (!iso) return "No successful sync yet";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "No successful sync yet";
  return `Last successful sync ${format(date, "MMM d, h:mm a")}`;
}

/**
 * Unified Sync centre: every connection's state, last successful sync,
 * current error, pending queue, and repair/reauth action in one panel.
 * Reuses the same status queries and sync actions as SyncAlert and the
 * per-service setup screens, so the panel can never disagree with them.
 */
export function SyncCentre() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const nativeAvailable = isNativeDeviceCalendarAvailable();

  useEffect(() => {
    if (!nativeAvailable) return;
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active && data.user) {
        setDeviceId(loadDeviceCalendarPreferences(data.user.id).deviceId);
      }
    });
    return () => {
      active = false;
    };
  }, [nativeAvailable]);

  const google = useQuery({
    queryKey: ["sync-status"],
    queryFn: () => getSyncStatus(),
    refetchInterval: 5 * 60 * 1000,
  });
  const outlook = useQuery({
    queryKey: ["outlook", "status"],
    queryFn: () => getOutlookStatus(),
    retry: false,
  });
  const device = useQuery({
    queryKey: ["device-calendar-status", deviceId],
    queryFn: () => getNativeDeviceCalendarStatus({ data: { deviceId: deviceId as string } }),
    enabled: nativeAvailable && Boolean(deviceId),
    retry: false,
  });

  const g = google.data;
  const o = outlook.data;
  const rows = deriveSyncCentreRows({
    google: {
      available: g?.available ?? true,
      connected: g?.connected ?? false,
      needsReauth: g?.needsReauth ?? false,
      lastSyncedAt: g?.lastSyncedAt ?? null,
      lastError: g?.lastError ?? null,
      minutesSinceSync: g?.minutesSinceSync ?? null,
      autoSyncEnabled: g?.settings.auto_sync_enabled ?? true,
      selectedCalendars: g?.settings.selected_calendar_ids.length ?? 0,
      pendingDeletions: g?.pendingDeletions ?? 0,
    },
    outlook: {
      connected: o?.connected ?? false,
      accountLabel: o?.accountLabel ?? null,
      needsReauth: o?.needsReauth ?? false,
      revocationPending: o?.revocationPending ?? false,
      lastSuccessAt: o?.lastSuccessAt ?? null,
      lastError: o?.lastError ?? (outlook.isError ? "Couldn't check Outlook status." : null),
      incomplete: o?.incomplete ?? false,
      selectedCalendars: o?.selectedCalendars ?? 0,
      pendingDeletions: o?.pendingDeletions ?? 0,
    },
    device: {
      nativeAvailable,
      importedItems: device.data?.importedItems ?? 0,
      calendarCount: device.data?.calendars.length ?? 0,
      lastRefreshedAt:
        device.data?.calendars
          .map((c) => c.lastRefreshedAt)
          .filter(Boolean)
          .sort()
          .pop() ?? null,
      error: device.isError ? "Couldn't read this device's imported calendars." : null,
    },
    email: {
      gmailConnected: g?.gmailConnected ?? false,
      outlookConnected: o?.connected ?? false,
      lastScanAt: g?.emailLastScanAt ?? null,
      lastError: g?.emailLastError ?? null,
    },
  });

  const loading = google.isLoading || outlook.isLoading || (nativeAvailable && device.isLoading);
  const problems = rows.filter(
    (r) => r.state === "error" || r.state === "needs-reauth" || r.state === "stale",
  ).length;

  async function runAction(row: SyncCentreRow, action: SyncCentreAction) {
    if (action.kind === "link") return;
    setBusy(row.id);
    const t = toast.loading(
      action.kind === "google-reconnect" ? "Reconnecting Google…" : `Syncing ${row.label}…`,
    );
    try {
      const errors =
        action.kind === "outlook-sync"
          ? (await syncOutlookNow()).errors
          : (action.kind === "google-reconnect"
              ? await reconnectCalendarSync()
              : await syncGoogleCalendar()
            ).errors;
      toast.dismiss(t);
      if (errors[0]) {
        toast.warning(`${row.label} still needs attention`, { description: errors[0] });
      } else {
        toast.success(`${row.label} is back in sync`);
      }
    } catch (err) {
      toast.dismiss(t);
      toast.error(err instanceof Error ? err.message : `Couldn't sync ${row.label}`);
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ["sync-status"] });
      void qc.invalidateQueries({ queryKey: ["outlook"] });
      void qc.invalidateQueries({ queryKey: ["appointments"] });
      void qc.invalidateQueries({ queryKey: ["day-replan-preview"] });
    }
  }

  return (
    <Card className="rounded-2xl bg-card/90 shadow-[0_18px_45px_rgba(0,46,40,0.04)]">
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <RefreshCw className="h-5 w-5" /> Sync centre
          </CardTitle>
          <CardDescription>
            Every connection in one place — state, last successful sync, errors, and anything still
            queued.
          </CardDescription>
        </div>
        <Badge variant={problems > 0 ? "destructive" : "secondary"}>
          {loading
            ? "Checking…"
            : problems > 0
              ? `${problems} need${problems === 1 ? "s" : ""} attention`
              : "All healthy"}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.map((row) => {
          const Icon = ICONS[row.id];
          const isBusy = busy === row.id;
          return (
            <div
              key={row.id}
              className={`rounded-xl border p-4 ${STATE_STYLES[row.state]}`}
              data-sync-connection={row.id}
              data-sync-state={row.state}
            >
              <div className="flex flex-wrap items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary/60 text-ink">
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium text-foreground">{row.label}</h3>
                    <Badge
                      variant={
                        row.state === "needs-reauth" || row.state === "error"
                          ? "destructive"
                          : row.state === "connected"
                            ? "secondary"
                            : "outline"
                      }
                    >
                      {row.state === "connected" ? (
                        <CheckCircle2 className="mr-1 h-3 w-3" />
                      ) : row.state === "needs-reauth" ? (
                        <PlugZap className="mr-1 h-3 w-3" />
                      ) : row.state === "error" || row.state === "stale" ? (
                        <AlertTriangle className="mr-1 h-3 w-3" />
                      ) : (
                        <Clock3 className="mr-1 h-3 w-3" />
                      )}
                      {row.stateLabel}
                    </Badge>
                    {row.pending !== null && row.pending > 0 && (
                      <Badge variant="outline">{row.pending} pending</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{row.detail}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {row.id === "email"
                      ? row.lastSuccessAt
                        ? `Last successful scan ${format(new Date(row.lastSuccessAt), "MMM d, h:mm a")}`
                        : "No successful scan yet"
                      : row.id === "device"
                        ? row.lastSuccessAt
                          ? `Last refreshed ${format(new Date(row.lastSuccessAt), "MMM d, h:mm a")}`
                          : "Never refreshed on this device"
                        : lastSuccessLabel(row.lastSuccessAt)}
                    {" · "}
                    {row.pendingLabel}
                  </p>
                  {row.error && (
                    <p className="mt-1 text-xs text-destructive break-words">{row.error}</p>
                  )}
                </div>
                {row.action.kind === "link" && row.action.to ? (
                  <Button asChild size="sm" variant="outline" className="shrink-0 bg-card/70">
                    <Link to={row.action.to}>{row.action.label}</Link>
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className="shrink-0"
                    disabled={busy !== null || loading}
                    onClick={() => void runAction(row, row.action)}
                  >
                    <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`} />
                    {isBusy ? "Working…" : row.action.label}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
