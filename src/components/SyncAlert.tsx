import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, PlugZap, RefreshCw, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSync, type SyncConnectionView } from "@/components/SyncProvider";
import { isProblem, relativeTime, untilLabel } from "@/lib/sync-health";

/**
 * Banner for a connection that is out of date, failing, or needs to be
 * reconnected. It is drawn only from the recorded sync state, so it goes
 * away by itself as soon as a sync succeeds — nothing dismisses or hides it.
 */
export function SyncAlert() {
  const sync = useSync();
  const problems = sync.connections.filter((c) => isProblem(c.settled));
  if (problems.length === 0) return null;
  return (
    <div className="mt-6 space-y-3">
      {problems.map((connection) => (
        <ConnectionAlert key={connection.id} connection={connection} />
      ))}
    </div>
  );
}

function ConnectionAlert({ connection }: { connection: SyncConnectionView }) {
  const sync = useSync();
  const [busy, setBusy] = useState(false);
  const reconnect = connection.settled === "reconnect";
  const last = relativeTime(connection.lastSuccessAt, sync.nowMs);
  const exact = connection.lastSuccessAt
    ? format(new Date(connection.lastSuccessAt), "MMM d, yyyy 'at' h:mm a")
    : null;
  const retryIn =
    !reconnect && connection.run.failures > 0
      ? untilLabel(connection.run.nextRetryAt, sync.nowMs)
      : null;

  async function run(kind: "retry" | "reconnect") {
    setBusy(true);
    try {
      const errors =
        connection.id === "outlook"
          ? (await sync.runOutlook()).errors
          : (await sync.runGoogle({ reconnect: kind === "reconnect" })).errors;
      if (errors[0]) toast.warning(`${connection.label} still needs attention`, { description: errors[0] });
      else toast.success(`${connection.label} is back in sync`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Couldn't reach ${connection.label}`);
    } finally {
      setBusy(false);
    }
  }

  const title = reconnect
    ? `${connection.label} needs reconnecting`
    : connection.settled === "failed"
      ? `${connection.label} sync failed`
      : `${connection.label} is out of date`;

  return (
    <div
      role="alert"
      data-sync-alert={connection.id}
      data-sync-state={connection.settled}
      className={`rounded-xl border px-4 py-3.5 ${
        reconnect ? "border-destructive/40 bg-destructive/5" : "border-accent/40 bg-accent/5"
      }`}
    >
      <div className="flex items-start gap-3">
        {reconnect ? (
          <PlugZap className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{title}</p>
          {connection.error ? (
            <p className="mt-1 break-words text-xs text-muted-foreground">{connection.error}</p>
          ) : null}
          <p className="mt-1 text-xs text-muted-foreground">
            {last ? (
              <>
                Last successful sync <span title={exact ?? undefined}>{last}</span>
                {exact ? ` (${exact})` : ""}.
              </>
            ) : (
              "No successful sync recorded yet."
            )}{" "}
            {reconnect
              ? "Automatic retries are paused until you reconnect."
              : connection.run.syncing
                ? "Trying again now…"
                : retryIn
                  ? `Trying again automatically ${retryIn}.`
                  : "Chronos-V keeps trying automatically."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {reconnect && connection.id === "outlook" ? (
              <Button asChild size="sm" className="bg-foreground text-background hover:bg-foreground/90">
                <Link to="/setup/outlook">
                  <PlugZap className="mr-1.5 h-3.5 w-3.5" /> Reconnect Outlook
                </Link>
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => void run(reconnect ? "reconnect" : "retry")}
                disabled={busy || connection.run.syncing}
                className="bg-foreground text-background hover:bg-foreground/90"
              >
                <RefreshCw
                  className={`mr-1.5 h-3.5 w-3.5 ${busy || connection.run.syncing ? "animate-spin" : ""}`}
                />
                {reconnect ? "Reconnect & sync" : "Retry now"}
              </Button>
            )}
            {!reconnect && connection.id === "google" ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void run("reconnect")}
                disabled={busy || connection.run.syncing}
              >
                <PlugZap className="mr-1.5 h-3.5 w-3.5" /> Full reconnect
              </Button>
            ) : null}
            <Button asChild size="sm" variant="ghost" className="text-muted-foreground">
              <Link to={connection.id === "outlook" ? "/setup/outlook" : "/setup/sync"}>
                <Settings className="mr-1 h-3.5 w-3.5" /> Sync settings
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
