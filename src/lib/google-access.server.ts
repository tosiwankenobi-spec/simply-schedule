/**
 * Which Google Calendar connection a signed-in person may use.
 *
 *  - Owner accounts keep the one shared workspace link (unchanged).
 *  - Everyone else uses ONLY their own connection: a per-user key issued
 *    after they sign in to Google themselves, stored encrypted and keyed by
 *    their user ID in the service-role-only `app_user_connections` table.
 *
 * A non-owner can never be handed the shared key, and a per-user key is only
 * ever looked up by the caller's own verified user ID. Fail-closed: any
 * lookup failure means "not connected".
 */

export const GOOGLE_CALENDAR_CONNECTOR_ID = "google_calendar";

export const GOOGLE_PERSONAL_UNAVAILABLE =
  "Google Calendar isn't available for your account yet. You can connect Outlook, your phone's calendars, or import a calendar file instead.";
export const GOOGLE_NOT_CONNECTED =
  "Google Calendar isn't connected. Connect your Google account in Calendar connections first.";

export type GoogleAccessMode = "owner" | "personal" | "not_connected" | "unavailable";

export type GoogleAccess =
  | { mode: "owner"; key: string }
  | { mode: "personal"; key: string }
  | { mode: "not_connected" }
  | { mode: "unavailable" };

export type GoogleAccessInputs = {
  /** Listed owner account (confirmed email) — may use the shared link. */
  isOwner: boolean;
  /** The shared workspace connection key, when one is linked. */
  sharedKey: string | null;
  /** Whether per-person Google sign-in has been set up for this workspace. */
  personalConfigured: boolean;
  /** This person's own stored connection key, if they connected. */
  personalKey: string | null;
};

/** Pure decision, unit-tested: the shared key only ever reaches an owner. */
export function decideGoogleAccess(input: GoogleAccessInputs): GoogleAccess {
  if (input.isOwner) {
    return input.sharedKey ? { mode: "owner", key: input.sharedKey } : { mode: "not_connected" };
  }
  if (!input.personalConfigured) return { mode: "unavailable" };
  if (!input.personalKey) return { mode: "not_connected" };
  return { mode: "personal", key: input.personalKey };
}

export function personalGoogleConfigured(): boolean {
  return Boolean(process.env["GOOGLE_CALENDAR_APP_USER_CONNECTOR_CLIENT_API_KEY"]);
}

export type GoogleAccessDeps = {
  isOwner?: (userId: string) => Promise<boolean>;
  personalKey?: (userId: string) => Promise<string | null>;
  personalConfigured?: () => boolean;
  sharedKey?: () => string | null;
};

export async function resolveGoogleCalendarAccess(
  userId: string,
  deps: GoogleAccessDeps = {},
): Promise<GoogleAccess> {
  const isOwner = await (deps.isOwner ??
    (async (id: string) => {
      const { sharedGoogleAllowed } = await import("./shared-google.server");
      return sharedGoogleAllowed(id);
    }))(userId);
  const personalConfigured = (deps.personalConfigured ?? personalGoogleConfigured)();
  let personalKey: string | null = null;
  if (!isOwner && personalConfigured) {
    try {
      personalKey = await (deps.personalKey ??
        (async (id: string) => {
          const { getConnectionKeyForUser } = await import("@/server/appUserConnections.server");
          return getConnectionKeyForUser(id, GOOGLE_CALENDAR_CONNECTOR_ID);
        }))(userId);
    } catch (error) {
      console.error("Google connection lookup failed; treating as not connected", error);
      personalKey = null;
    }
  }
  return decideGoogleAccess({
    isOwner,
    sharedKey: isOwner
      ? (deps.sharedKey ?? (() => process.env["GOOGLE_CALENDAR_API_KEY"] ?? null))()
      : null,
    personalConfigured,
    personalKey,
  });
}
