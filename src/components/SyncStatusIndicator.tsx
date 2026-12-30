import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { AlertTriangle, CheckCircle2, Clock3, PlugZap, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSync, type SyncConnectionView } from "@/components/SyncProvider";
import {
  HEALTH_LABEL,
  relativeTime,
  untilLabel,
  type SyncHealthState,
} from "@/lib/sync-health";

function StateIcon({ state, className }: { state: SyncHealthState; className?: string }) {
  if (state === "syncing") return <RefreshCw className={`animate-spin ${className ?? ""}`} aria-hidden />;
  if (state === "synced") return <CheckCircle2 className={className} aria-hidden />;
  if (state === "reconnect") return <PlugZap className={className} aria-hidden />;
  if (state === "failed" || state === "stale") return <AlertTriangle className={className} aria-hidden />;
  return <Clock3 className={className} aria-hidden />;
}

const DOT: Record<SyncHealthState, string> = {
  synced: "bg-leaf",
  syncing: "bg-leaf",
  stale: "bg-gold",
  failed: "bg-destructive",
  reconnect: "bg-destructive",
  waiting: "bg-gold",
  "not-connected": "bg-muted-foreground/50",
};

/**
 * Small always-visible sync status: synced / syncing / out of date / failed /
 * reconnect needed, with the last successful sync as relative time (exact
 * time on hover and in the detail panel).
 */
export function SyncStatusIndicator({ tone = "light" }: { tone?: "light" | "dark" }) {
  const sync = useSync();
  if (sync.connections.length === 0) return null;

  const newest =
    sync.connections
      .map((c) => c.lastSuccessAt)
      .filter((v): v is string => Boolean(v))
      .sort()
      .pop() ?? null;
  const relative = relativeTime(newest, sync.nowMs);
  const exact = newest ? format(new Date(newest), "MMM d, yyyy 'at' h:mm:ss a") : null;
  const summary =
    sync.overall === "synced" && relative ? `Synced ${relative}` : HEALTH_LABEL[sync.overall];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-sync-indicator={sync.overall}
          title={exact ? `Last successful sync: ${exact}` : "No successful sync yet"}
          aria-label={`Calendar sync status: ${summary}. Open details.`}
          className={`inline-flex min-h-9 max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
            tone === "dark"
              ? "border-paper/15 bg-paper/5 text-paper/80 hover:bg-paper/10"
              : "border-border bg-card/80 text-foreground hover:bg-card"
          }`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[sync.overall]}`} aria-hidden />
          <span className="truncate" aria-live="polite">
            {summary}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] space-y-3">
        <p className="font-serif text-lg">Calendar sync</p>
        {sync.connections.map((connection) => (
          <ConnectionDetail key={connection.id} connection={connection} />
        ))}
        <Link to="/setup/sync" className="inline-block text-xs text-muted-foreground underline underline-offset-2">
          All sync settings
        </Link>
      </PopoverContent>
    </Popover>
  );
}

function ConnectionDetail({ connection }: { connection: SyncConnectionView }) {
  const sync = useSync();
  const relative = relativeTime(connection.lastSuccessAt, sync.nowMs);
  const exact = connection.lastSuccessAt
    ? format(new Date(connection.lastSuccessAt), "MMM d, yyyy 'at' h:mm:ss a")
    : null;
  const retryIn =
    connection.run.failures > 0 && connection.state !== "reconnect"
      ? untilLabel(connection.run.nextRetryAt, sync.nowMs)
      : null;

  async function retry() {
    try {
      const errors =
        connection.id === "outlook"
          ? (await sync.runOutlook()).errors
          : (await sync.runGoogle({ reconnect: connection.state === "reconnect" })).errors;
      if (errors[0]) toast.warning(`${connection.label} still needs attention`, { description: errors[0] });
      else toast.success(`${connection.label} is in sync`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Couldn't reach ${connection.label}`);
    }
  }

  return (
    <div
      className="rounded-xl border border-border p-3"
      data-sync-detail={connection.id}
      data-sync-state={connection.state}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{connection.label}</p>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <StateIcon state={connection.state} className="h-3.5 w-3.5" />
          {HEALTH_LABEL[connection.state]}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {relative && exact
          ? `Last successful sync ${relative} — ${exact}`
          : "No successful sync recorded yet."}
      </p>
      {connection.error ? (
        <p className="mt-1 break-words text-xs text-destructive">{connection.error}</p>
      ) : null}
      {retryIn ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {connection.run.failures} failed {connection.run.failures === 1 ? "try" : "tries"} in a
          row. Trying again {retryIn}.
        </p>
      ) : null}
      <div className="mt-2">
        {connection.state === "reconnect" && connection.id === "outlook" ? (
          <Button asChild size="sm" variant="outline">
            <Link to="/setup/outlook">Reconnect Outlook</Link>
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={connection.run.syncing}
            onClick={() => void retry()}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${connection.run.syncing ? "animate-spin" : ""}`} />
            {connection.run.syncing
              ? "Syncing…"
              : connection.state === "reconnect"
                ? "Reconnect & sync"
                : "Sync now"}
          </Button>
        )}
      </div>
    </div>
  );
}
