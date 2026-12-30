/**
 * Each person's own Google Calendar connection (per-user OAuth through the
 * Lovable connector gateway). The user always comes from the verified
 * session, never from input. Owner accounts keep the shared owner link and
 * never pass through here.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { GOOGLE_CALENDAR_CONNECTOR_ID, GOOGLE_CALENDAR_SCOPES } from "./google-calendar";

const GATEWAY_BASE_URL = "https://connector-gateway.lovable.dev";

export const startGoogleCalendarConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ authorizationUrl: string }> => {
    const { resolveGoogleCalendarAccess, GOOGLE_PERSONAL_UNAVAILABLE } = await import(
      "./google-access.server"
    );
    const access = await resolveGoogleCalendarAccess(context.userId);
    if (access.mode === "owner") {
      throw new Error("This account already uses the owner's Google Calendar link.");
    }
    const clientKey = process.env["GOOGLE_CALENDAR_APP_USER_CONNECTOR_CLIENT_API_KEY"];
    if (access.mode === "unavailable" || !clientKey) throw new Error(GOOGLE_PERSONAL_UNAVAILABLE);

    const { assertCalendarConnectionAllowed } = await import("./plus-gate.server");
    await assertCalendarConnectionAllowed(context.userId, GOOGLE_CALENDAR_CONNECTOR_ID);

    const request = getRequest();
    if (!request) throw new Error("Connecting Google Calendar must start from the app.");
    const url = new URL(request.url);
    const sandboxHost =
      url.hostname === "localhost" ? request.headers.get("x-forwarded-host") : null;
    const returnUrl = new URL(
      "/oauth/google-calendar/return",
      sandboxHost ? `https://${sandboxHost}` : url.origin,
    ).toString();

    const { authorizeAppUserOAuth } = await import("@/integrations/lovable/appUserConnector");
    const { authorizationUrl } = await authorizeAppUserOAuth({
      gatewayBaseUrl: GATEWAY_BASE_URL,
      connectorId: GOOGLE_CALENDAR_CONNECTOR_ID,
      appUserId: context.userId,
      clientAPIKey: clientKey,
      returnUrl,
      credentialsConfiguration: { scopes: [...GOOGLE_CALENDAR_SCOPES] },
    });
    return { authorizationUrl };
  });

export const completeGoogleCalendarConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { code: string }) => {
    if (!input || typeof input.code !== "string" || !input.code.trim() || input.code.length > 2000) {
      throw new Error("Missing connection code.");
    }
    return { code: input.code.trim() };
  })
  .handler(async ({ data, context }): Promise<{ ok: true; account: string | null }> => {
    const { resolveGoogleCalendarAccess, personalGoogleConfigured, GOOGLE_PERSONAL_UNAVAILABLE } =
      await import("./google-access.server");
    if (!personalGoogleConfigured()) throw new Error(GOOGLE_PERSONAL_UNAVAILABLE);
    if ((await resolveGoogleCalendarAccess(context.userId)).mode === "owner") {
      throw new Error("This account already uses the owner's Google Calendar link.");
    }
    const { assertCalendarConnectionAllowed } = await import("./plus-gate.server");
    await assertCalendarConnectionAllowed(context.userId, GOOGLE_CALENDAR_CONNECTOR_ID);

    const { exchangeAppUserOAuthCode, callAsAppUser } = await import(
      "@/integrations/lovable/appUserConnector"
    );
    const { saveConnectionKeyForUser } = await import("@/server/appUserConnections.server");
    const { connectionAPIKey, connectorId } = await exchangeAppUserOAuthCode(
      GATEWAY_BASE_URL,
      data.code,
    );
    if (connectorId !== GOOGLE_CALENDAR_CONNECTOR_ID) {
      throw new Error("That connection was for a different service.");
    }

    // Which Google account this is, shown back to the person. Best-effort.
    let account: string | null = null;
    try {
      const res = await callAsAppUser({
        gatewayBaseUrl: GATEWAY_BASE_URL,
        connectionAPIKey,
        connectorId: GOOGLE_CALENDAR_CONNECTOR_ID,
        path: "/calendar/v3/users/me/calendarList/primary",
      });
      if (res.ok) {
        const body = (await res.json()) as { id?: unknown };
        if (typeof body.id === "string" && body.id.includes("@")) account = body.id.slice(0, 200);
      }
    } catch {
      account = null;
    }

    // Saved under the caller's own user ID — the only ID it is ever read by.
    await saveConnectionKeyForUser(context.userId, connectorId, connectionAPIKey, account);

    // A fresh connection never inherits deletions queued for an earlier one.
    await context.supabase
      .from("pending_calendar_deletions")
      .delete()
      .eq("user_id", context.userId)
      .eq("provider", "google_calendar");

    // A fresh connection starts from a clean slate: no old error, full first sync.
    await context.supabase
      .from("sync_state")
      .update({ sync_token: null, last_error: null })
      .eq("user_id", context.userId)
      .like("provider", "google_calendar%");
    return { ok: true, account };
  });

export type GoogleDisconnectOutcome = { disconnected: boolean; message: string };

/** Always free. Removes this person's Google access and the copies Chronos-V made. */
export const disconnectGoogleCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GoogleDisconnectOutcome> => {
    const { sharedGoogleAllowed } = await import("./shared-google.server");
    if (await sharedGoogleAllowed(context.userId)) {
      return {
        disconnected: false,
        message: "This account uses the owner's Google link, which is managed in Lovable.",
      };
    }
    const { getConnectionKeyForUser, deleteConnectionForUser, markRevocationState } = await import(
      "@/server/appUserConnections.server"
    );
    const key = await getConnectionKeyForUser(context.userId, GOOGLE_CALENDAR_CONNECTOR_ID);
    if (key) {
      try {
        const { disconnectAppUser } = await import("@/integrations/lovable/appUserConnector");
        await disconnectAppUser({
          gatewayBaseUrl: GATEWAY_BASE_URL,
          connectionAPIKey: key,
          connectorId: GOOGLE_CALENDAR_CONNECTOR_ID,
        });
      } catch (error) {
        const raw = error instanceof Error ? error.message : "";
        const alreadyGone = /\b(401|404)\b|not\s*found|unknown.connection/i.test(raw);
        if (!alreadyGone) {
          await markRevocationState(context.userId, GOOGLE_CALENDAR_CONNECTOR_ID, {
            pending: true,
            error: "Google did not confirm the disconnect.",
          });
          return {
            disconnected: false,
            message:
              "Google didn't confirm the disconnect, so the connection was kept. Please try again in a moment.",
          };
        }
      }
    }
    await deleteConnectionForUser(context.userId, GOOGLE_CALENDAR_CONNECTOR_ID);

    // Remove what the sync created here, without touching Google Calendar.
    // Deleting a linked appointment queues a deletion in Google, so the links
    // are severed first, then the copies go, and only then is the queue of
    // pending Google deletions cleared — strictly in this order.
    const db = context.supabase;
    const unlink = await db
      .from("appointments")
      .update({
        calendar_event_id: null,
        calendar_id: null,
        calendar_etag: null,
        last_synced_at: null,
        remote_updated_at: null,
      })
      .eq("user_id", context.userId)
      .eq("source", "google_calendar");
    const removed = unlink.error
      ? unlink
      : await db
          .from("appointments")
          .delete()
          .eq("user_id", context.userId)
          .eq("source", "google_calendar");
    const queue = await db
      .from("pending_calendar_deletions")
      .delete()
      .eq("user_id", context.userId)
      .eq("provider", "google_calendar");
    const state = await db
      .from("sync_state")
      .delete()
      .eq("user_id", context.userId)
      .like("provider", "google_calendar%");
    if (unlink.error || removed.error || queue.error || state.error) {
      return {
        disconnected: true,
        message:
          "Google is disconnected, but some synced copies could not be removed. Use Privacy to delete them.",
      };
    }
    return {
      disconnected: true,
      message:
        "Google Calendar disconnected. The copies in Chronos-V were removed; your Google calendar is untouched.",
    };
  });
