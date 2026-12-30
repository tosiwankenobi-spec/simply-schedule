import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { GOOGLE_CALENDAR_CONNECTOR_ID, parseGoogleOAuthCallback } from "@/lib/google-calendar";

export const Route = createFileRoute("/oauth/google-calendar/return")({
  component: GoogleCalendarOAuthReturn,
  head: () => ({
    meta: [
      { title: "Finishing Google Calendar connection · Chronos-V" },
      {
        name: "description",
        content: "Chronos-V is completing the private Google Calendar connection for your account.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
});

/**
 * Runs in the sign-in pop-up. It only passes the one-time code back to the
 * Chronos-V window that opened it; that window (which holds the signed-in
 * session) finishes the connection on the server. No key ever reaches here.
 */
function GoogleCalendarOAuthReturn() {
  const [message, setMessage] = useState("Finishing your Google Calendar connection…");

  useEffect(() => {
    const result = parseGoogleOAuthCallback(window.location.search);
    if (!window.opener || window.opener === window) {
      setMessage(
        result.ok
          ? "Google sign-in finished. Go back to Chronos-V and press Connect Google Calendar again to complete it."
          : result.message,
      );
      return;
    }
    window.opener.postMessage(
      result.ok
        ? {
            type: "appUserConnectorOAuthComplete",
            connectorId: GOOGLE_CALENDAR_CONNECTOR_ID,
            code: result.code,
          }
        : {
            type: "appUserConnectorOAuthFailed",
            connectorId: GOOGLE_CALENDAR_CONNECTOR_ID,
            code: null,
            message: result.message,
          },
      window.location.origin,
    );
    if (!result.ok) setMessage(result.message);
    window.close();
  }, []);

  return (
    <main className="grid min-h-screen place-items-center bg-background px-6 text-center">
      <p className="max-w-sm text-sm text-muted-foreground" role="status" aria-live="polite">
        {message}
      </p>
    </main>
  );
}
