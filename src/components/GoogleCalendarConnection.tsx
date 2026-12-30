import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import { toast } from "sonner";
import { CalendarCheck, Link2Off, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  completeGoogleCalendarConnect,
  disconnectGoogleCalendar,
  startGoogleCalendarConnect,
} from "@/lib/google-calendar.functions";
import { GOOGLE_CALENDAR_CONNECTOR_ID } from "@/lib/google-calendar";
import { isPlusRequiredMessage } from "@/lib/billing";

/** Resolves with the one-time code the sign-in pop-up hands back. */
function waitForGoogleCompletion(popup: Window) {
  return new Promise<string>((resolve, reject) => {
    const cleanup = () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(poll);
    };
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; connectorId?: string; code?: unknown; message?: unknown } | null;
      if (
        event.origin !== window.location.origin ||
        event.source !== popup ||
        data?.connectorId !== GOOGLE_CALENDAR_CONNECTOR_ID ||
        (data.type !== "appUserConnectorOAuthComplete" && data.type !== "appUserConnectorOAuthFailed")
      )
        return;
      cleanup();
      if (data.type === "appUserConnectorOAuthComplete" && typeof data.code === "string") {
        resolve(data.code);
        return;
      }
      popup.close();
      reject(
        new Error(
          typeof data.message === "string" && data.message
            ? data.message
            : "The Google connection was not completed.",
        ),
      );
    };
    window.addEventListener("message", onMessage);
    const poll = window.setInterval(() => {
      if (!popup.closed) return;
      cleanup();
      reject(new Error("The Google window closed before finishing."));
    }, 500);
  });
}

export function GoogleCalendarConnection({
  mode,
  accountLabel,
  needsReauth,
}: {
  mode: "personal" | "not_connected";
  accountLabel: string | null;
  needsReauth: boolean;
}) {
  const qc = useQueryClient();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [plusNeeded, setPlusNeeded] = useState<string | null>(null);
  const inApp = Capacitor.isNativePlatform();

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["sync-status"] });
    void qc.invalidateQueries({ queryKey: ["google-calendars"] });
    void qc.invalidateQueries({ queryKey: ["appointments"] });
    void qc.invalidateQueries({ queryKey: ["onboarding-checklist"] });
  };

  const connect = useMutation({
    mutationFn: async () => {
      setPlusNeeded(null);
      const popup = window.open("", "chronos-google-oauth", "width=600,height=760");
      if (!popup) throw new Error("Allow pop-ups for Chronos-V, then try again.");
      let code: string;
      try {
        const { authorizationUrl } = await startGoogleCalendarConnect();
        const completion = waitForGoogleCompletion(popup);
        popup.location.href = authorizationUrl;
        code = await completion;
      } catch (error) {
        popup.close();
        throw error;
      }
      // Finished here, in the signed-in window — never in the pop-up.
      return completeGoogleCalendarConnect({ data: { code } });
    },
    onSuccess: (result) => {
      refresh();
      toast.success(
        result.account ? `Google Calendar connected as ${result.account}` : "Google Calendar connected",
        { description: "Press Sync now to bring in your events." },
      );
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : "Google Calendar could not be connected.";
      if (isPlusRequiredMessage(message)) setPlusNeeded(message);
      toast.error(message);
    },
  });

  const disconnect = useMutation({
    mutationFn: () => disconnectGoogleCalendar(),
    onSuccess: (result) => {
      refresh();
      if (result.disconnected) toast.success(result.message);
      else toast.error(result.message);
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Google Calendar could not be disconnected."),
  });

  const connected = mode === "personal";

  return (
    <section
      aria-labelledby="google-connection-title"
      className="mt-6 rounded-2xl border border-border bg-card/90 p-5 shadow-[0_18px_45px_rgba(0,46,40,0.04)] sm:p-6"
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-ink">
          <CalendarCheck className="h-4.5 w-4.5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="google-connection-title" className="font-serif text-2xl">
            Your Google Calendar
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground" role="status">
            {connected
              ? needsReauth
                ? `Connected${accountLabel ? ` as ${accountLabel}` : ""}, but Google is no longer allowing access. Reconnect to resume syncing.`
                : `Connected${accountLabel ? ` as ${accountLabel}` : ""}. Only you can see or use this connection.`
              : "Sign in to your own Google account to sync its calendars. The connection is private to your Chronos-V account, and Chronos-V never sees your Google password."}
          </p>
        </div>
      </div>

      {plusNeeded ? (
        <p className="mt-4 rounded-xl border border-border bg-background/60 p-3 text-sm text-foreground" role="alert">
          {plusNeeded}{" "}
          <Link to="/pricing" className="font-medium underline underline-offset-4">
            See Plus
          </Link>
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {inApp && !connected ? (
          <p className="text-sm text-muted-foreground">
            To connect Google Calendar, open verolane.online in your phone's browser, sign in and
            connect it there. It then syncs here too.
          </p>
        ) : (
          <Button onClick={() => connect.mutate()} disabled={connect.isPending || (inApp && connected)}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${connect.isPending ? "animate-spin" : ""}`} aria-hidden />
            {connect.isPending
              ? "Waiting for Google…"
              : connected
                ? "Reconnect Google account"
                : "Connect Google Calendar"}
          </Button>
        )}
        {connected ? (
          <Button
            variant="outline"
            onClick={() => setConfirmDisconnect(true)}
            disabled={disconnect.isPending}
          >
            <Link2Off className="mr-1.5 h-4 w-4" aria-hidden />
            {disconnect.isPending ? "Disconnecting…" : "Disconnect"}
          </Button>
        ) : null}
      </div>

      <AlertDialog open={confirmDisconnect} onOpenChange={setConfirmDisconnect}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Google Calendar?</AlertDialogTitle>
            <AlertDialogDescription>
              Chronos-V stops reading your Google calendars and removes the copies it made here.
              Nothing is deleted from your Google calendar. You can connect again at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep connected</AlertDialogCancel>
            <AlertDialogAction onClick={() => disconnect.mutate()}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
