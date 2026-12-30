import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as Array<{ url: string; body: any; key: string | null }>,
  rows: new Map<string, any>(),
  owners: new Set<string>(),
  plan: "plus" as "free" | "plus",
  connected: [] as string[],
  nextHandle: "handle-a",
}));

vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => (handler: any) => handler,
  createServerFn: () => {
    let validate = (input: any) => input;
    const chain = {
      middleware: () => chain,
      inputValidator: (fn: any) => {
        validate = fn;
        return chain;
      },
      handler: (fn: any) => (input: any) => fn({ ...input, data: validate(input?.data) }),
    };
    return chain;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => new Request("https://verolane.online/setup/sync"),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (tableName: string) => {
      const filters: Record<string, string> = {};
      let op: "select" | "delete" | "update" = "select";
      const key = () => `${filters["user_id"]}:${filters["connector_id"]}`;
      const chain: any = {
        upsert: async (row: any) => {
          state.rows.set(`${row.user_id}:${row.connector_id}`, row);
          return { error: null };
        },
        select: () => chain,
        delete: () => {
          op = "delete";
          return chain;
        },
        update: () => {
          op = "update";
          return chain;
        },
        in: () => chain,
        eq: (column: string, value: string) => {
          filters[column] = value;
          return chain;
        },
        maybeSingle: async () => ({ data: state.rows.get(key()) ?? null, error: null }),
        then: (resolve: any) => {
          if (op === "delete") {
            state.rows.delete(key());
            return resolve({ error: null });
          }
          if (op === "update") return resolve({ error: null });
          // The "which calendars are connected" reads of the Plus limit.
          if (tableName === "appointments") {
            return resolve({ count: state.connected.includes("device_calendar") ? 1 : 0, error: null });
          }
          return resolve({
            data: state.connected
              .filter((c) => c !== "device_calendar")
              .map((connector_id) => ({ connector_id })),
            error: null,
          });
        },
      };
      return chain;
    },
  },
}));
vi.mock("../src/lib/shared-google.server", () => ({
  sharedGoogleAllowed: async (userId: string) => state.owners.has(userId),
}));
vi.mock("../src/lib/billing.server", () => ({ getPlanForUser: async () => state.plan }));

import {
  completeGoogleCalendarConnect,
  disconnectGoogleCalendar,
  startGoogleCalendarConnect,
} from "../src/lib/google-calendar.functions";
import { resolveGoogleCalendarAccess } from "../src/lib/google-access.server";

const start = startGoogleCalendarConnect as unknown as (input: any) => Promise<any>;
const complete = completeGoogleCalendarConnect as unknown as (input: any) => Promise<any>;
const disconnect = disconnectGoogleCalendar as unknown as (input: any) => Promise<any>;

function userDb() {
  const chain: any = {
    update: () => chain,
    delete: () => chain,
    eq: () => chain,
    like: async () => ({ error: null }),
    then: (resolve: any) => resolve({ error: null }),
  };
  return { from: () => chain };
}
const ctx = (userId: string) => ({ context: { userId, supabase: userDb() } });

describe("each person's own Google Calendar connection (synthetic gateway)", () => {
  beforeEach(() => {
    state.calls = [];
    state.rows.clear();
    state.owners = new Set(["owner-1"]);
    state.plan = "plus";
    state.connected = [];
    state.nextHandle = "handle-a";
    vi.stubEnv("LOVABLE_API_KEY", "synthetic-workspace");
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "shared-owner-key");
    vi.stubEnv("GOOGLE_CALENDAR_APP_USER_CONNECTOR_CLIENT_API_KEY", "synthetic-client");
    vi.stubEnv("APP_USER_CONNECTION_KEY_SECRET", Buffer.alloc(32, 9).toString("base64"));
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      state.calls.push({ url, body, key: headers.get("X-Connection-Api-Key") });
      if (url.endsWith("/oauth2/authorize")) {
        return Response.json({ authorization_url: "https://accounts.google.com/o/oauth2/v2/auth", session_id: "s" });
      }
      if (url.endsWith("/oauth2/exchange")) {
        return Response.json({ api_key: state.nextHandle, connector_id: "google_calendar" });
      }
      if (url.includes("/calendarList/primary")) return Response.json({ id: "person@example.com" });
      if (url.endsWith("/app-users/connection")) return Response.json({ ok: true });
      return Response.json({}, { status: 404 });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("starts consent for the signed-in user with calendar-only scopes and the web return page", async () => {
    await start(ctx("user-a"));
    const body = state.calls[0]?.body;
    expect(body.connector_id).toBe("google_calendar");
    expect(body.app_user_id).toBe("user-a");
    expect(body.return_url).toBe("https://verolane.online/oauth/google-calendar/return");
    expect(body.credentials_configuration.scopes).toEqual([
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
      "https://www.googleapis.com/auth/calendar.events",
    ]);
  });

  test("is safely gated while per-person Google sign-in is not set up", async () => {
    vi.stubEnv("GOOGLE_CALENDAR_APP_USER_CONNECTOR_CLIENT_API_KEY", "");
    await expect(start(ctx("user-a"))).rejects.toThrow(/isn't available for your account yet/);
    await expect(complete({ ...ctx("user-a"), data: { code: "c" } })).rejects.toThrow(
      /isn't available for your account yet/,
    );
    expect(state.calls).toHaveLength(0);
    expect((await resolveGoogleCalendarAccess("user-a")).mode).toBe("unavailable");
  });

  test("saves the key encrypted under the caller, and user B cannot see or use it", async () => {
    const result = await complete({ ...ctx("user-a"), data: { code: "one-time" } });
    expect(result).toEqual({ ok: true, account: "person@example.com" });
    const row = state.rows.get("user-a:google_calendar");
    expect(row.connection_key_ciphertext).not.toContain("handle-a");
    expect(row.account_label).toBe("person@example.com");

    expect(await resolveGoogleCalendarAccess("user-a")).toEqual({ mode: "personal", key: "handle-a" });
    // User B has no connection, is not handed A's key, and never the owner's.
    const b = await resolveGoogleCalendarAccess("user-b");
    expect(b).toEqual({ mode: "not_connected" });

    // B connecting their own account does not touch A's.
    state.nextHandle = "handle-b";
    await complete({ ...ctx("user-b"), data: { code: "one-time-b" } });
    expect(await resolveGoogleCalendarAccess("user-a")).toEqual({ mode: "personal", key: "handle-a" });
    expect(await resolveGoogleCalendarAccess("user-b")).toEqual({ mode: "personal", key: "handle-b" });
  });

  test("the owner stays on the existing shared link and cannot be re-routed", async () => {
    expect(await resolveGoogleCalendarAccess("owner-1")).toEqual({
      mode: "owner",
      key: "shared-owner-key",
    });
    await expect(start(ctx("owner-1"))).rejects.toThrow(/owner's Google Calendar link/);
    expect((await disconnect(ctx("owner-1"))).disconnected).toBe(false);
    expect(state.calls).toHaveLength(0);
  });

  test("a non-owner is never given the shared owner key", async () => {
    for (const id of ["user-a", "user-b", "stranger"]) {
      const access = await resolveGoogleCalendarAccess(id);
      expect("key" in access ? access.key : null).not.toBe("shared-owner-key");
    }
  });

  test("disconnect revokes with the caller's own key and removes only their row", async () => {
    await complete({ ...ctx("user-a"), data: { code: "one-time" } });
    state.nextHandle = "handle-b";
    await complete({ ...ctx("user-b"), data: { code: "one-time-b" } });
    state.calls = [];

    const outcome = await disconnect(ctx("user-a"));
    expect(outcome.disconnected).toBe(true);
    const revoke = state.calls.find((c) => c.url.endsWith("/app-users/connection"));
    expect(revoke?.key).toBe("handle-a");
    expect(state.rows.has("user-a:google_calendar")).toBe(false);
    expect(state.rows.has("user-b:google_calendar")).toBe(true);
    expect((await resolveGoogleCalendarAccess("user-a")).mode).toBe("not_connected");
  });

  test("a Free account with another calendar connected is asked to upgrade", async () => {
    state.plan = "free";
    state.connected = ["microsoft_outlook"];
    await expect(start(ctx("user-a"))).rejects.toThrow(/part of Chronos-V Plus/);
    state.connected = [];
    await expect(start(ctx("user-a"))).resolves.toHaveProperty("authorizationUrl");
  });
});
