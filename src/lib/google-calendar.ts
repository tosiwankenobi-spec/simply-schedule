/** Browser-safe constants and helpers for each person's own Google Calendar connection. */

export const GOOGLE_CALENDAR_CONNECTOR_ID = "google_calendar";

/**
 * Least access that two-way sync needs: read the calendar list, and read and
 * write events. No Gmail, no contacts, no calendar sharing settings.
 */
export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events",
] as const;

export type GoogleOAuthCallback = { ok: true; code: string } | { ok: false; message: string };

/** Reads the result the connection service sends back to the return page. */
export function parseGoogleOAuthCallback(search: string): GoogleOAuthCallback {
  const params = new URLSearchParams(search);
  if (params.get("success") !== "true") {
    return {
      ok: false,
      message: (params.get("error")?.trim() || "The Google sign-in did not complete.").slice(0, 240),
    };
  }
  const connector = params.get("connector_id");
  if (connector && connector !== GOOGLE_CALENDAR_CONNECTOR_ID) {
    return { ok: false, message: "That sign-in was for a different service. Please try again." };
  }
  const code = params.get("code")?.trim();
  if (!code) {
    return {
      ok: false,
      message:
        params.get("offline_access_allowed") === "false"
          ? "Google access was granted without permission to stay connected. Connect again and allow ongoing access so your calendar can stay in sync."
          : "Google sign-in finished without a completion code. Please connect again.",
    };
  }
  return { ok: true, code };
}
