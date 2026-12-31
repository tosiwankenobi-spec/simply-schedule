import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  FREE_FEATURE_LIST,
  FREE_LIMITS,
  PLUS_FEATURES,
  PLUS_FEATURE_LIST,
  PLUS_PRICES,
  isPlusRequiredMessage,
  planningHorizonDays,
  plusRequiredMessage,
} from "../src/lib/billing";
import {
  PlusRequiredError,
  assertCalendarConnectionAllowed,
  calendarConnectionAllowed,
  requirePlus,
} from "../src/lib/plus-gate.server";
import {
  decideGoogleAccess,
  resolveGoogleCalendarAccess,
} from "../src/lib/google-access.server";
import { GOOGLE_CALENDAR_SCOPES, parseGoogleOAuthCallback } from "../src/lib/google-calendar";
import { isBookingSlug, isPlausibleBookingToken } from "../src/lib/booking-links";
import { buildOnboardingItems, resolveOnboarding } from "../src/lib/onboarding";

const read = (path: string) => readFileSync(path, "utf8");
const free = async () => "free" as const;
const plus = async () => "plus" as const;

describe("Plus is enforced on the server", () => {
  it("refuses a Free account with a recognisable upgrade message", async () => {
    await expect(requirePlus("u1", "booking_links", { getPlan: free })).rejects.toBeInstanceOf(
      PlusRequiredError,
    );
    await expect(requirePlus("u1", "forecasting", { getPlan: free })).rejects.toThrow(
      /part of Chronos-V Plus/,
    );
    expect(isPlusRequiredMessage(plusRequiredMessage("household"))).toBe(true);
    expect(isPlusRequiredMessage("Something else went wrong")).toBe(false);
  });

  it("lets a Plus account (paid or owner grant) through", async () => {
    await expect(requirePlus("u1", "booking_links", { getPlan: plus })).resolves.toBeUndefined();
  });

  it.each([
    ["src/lib/release-a.functions.ts", '"booking_links"'],
    ["src/lib/capacity-forecast.functions.ts", '"forecasting"'],
    ["src/lib/household.functions.ts", '"household"'],
    ["src/lib/learning.functions.ts", '"replan_learning"'],
    ["src/lib/outlook-inbox.functions.ts", '"smart_inbox"'],
    ["src/lib/gmail.functions.ts", '"smart_inbox"'],
  ])("%s checks the plan on the server", (file, feature) => {
    const src = read(file);
    expect(src).toContain("requirePlus(");
    expect(src).toContain(feature);
  });

  it("checks the calendar limit where a calendar is connected", () => {
    for (const file of [
      "src/lib/outlook.functions.ts",
      "src/lib/google-calendar.functions.ts",
      "src/lib/device-calendar.functions.ts",
    ]) {
      expect(read(file)).toContain("assertCalendarConnectionAllowed(");
    }
  });

  it("a booking link stops taking bookings when its owner is not on Plus", () => {
    const src = read("src/lib/release-a.functions.ts");
    const load = src.slice(src.indexOf("async function loadPublicLink"), src.indexOf("async function busyIntervals"));
    expect(load).toContain("hasPlus(");
  });

  it("never gates export, deletion or disconnecting", () => {
    for (const file of ["src/lib/privacy.functions.ts", "src/lib/privacy.server.ts"]) {
      expect(read(file)).not.toContain("requirePlus(");
    }
    const outlook = read("src/lib/outlook.functions.ts");
    const disconnect = outlook.slice(outlook.indexOf("export const disconnectOutlookAccount"));
    expect(disconnect.slice(0, 400)).not.toContain("plus-gate");
    const google = read("src/lib/google-calendar.functions.ts");
    const googleDisconnect = google.slice(google.indexOf("export const disconnectGoogleCalendar"));
    expect(googleDisconnect).not.toContain("plus-gate");
  });
});

describe("Free keeps one connected calendar", () => {
  it("allows the first calendar and a reconnect of the same one", () => {
    expect(calendarConnectionAllowed("free", "microsoft_outlook", [])).toBe(true);
    expect(calendarConnectionAllowed("free", "microsoft_outlook", ["microsoft_outlook"])).toBe(true);
  });

  it("refuses a second calendar on Free and allows it on Plus", async () => {
    expect(calendarConnectionAllowed("free", "google_calendar", ["microsoft_outlook"])).toBe(false);
    expect(calendarConnectionAllowed("plus", "google_calendar", ["microsoft_outlook"])).toBe(true);
    await expect(
      assertCalendarConnectionAllowed("u1", "device_calendar", {
        getPlan: free,
        connected: async () => ["google_calendar"],
      }),
    ).rejects.toBeInstanceOf(PlusRequiredError);
    await expect(
      assertCalendarConnectionAllowed("u1", "device_calendar", {
        getPlan: plus,
        connected: async () => ["google_calendar", "microsoft_outlook"],
      }),
    ).resolves.toBeUndefined();
  });

  it("matches the limit the pricing page states", () => {
    expect(FREE_LIMITS.calendarConnections).toBe(1);
    expect(FREE_FEATURE_LIST.join(" ")).toContain("1 connected calendar");
  });
});

describe("pricing claims match what is enforced", () => {
  it("keeps the public prices", () => {
    expect(PLUS_PRICES.month.label).toBe("CA$9.99");
    expect(PLUS_PRICES.year.label).toBe("CA$79");
  });

  it("no longer claims what the app cannot enforce", () => {
    const claims = [...FREE_FEATURE_LIST, ...PLUS_FEATURE_LIST].join(" | ");
    expect(claims).not.toMatch(/Priority sync/i);
    expect(claims).not.toMatch(/email connections/i);
    expect(claims).not.toMatch(/Gmail/i);
    expect(PLUS_FEATURES as readonly string[]).not.toContain("priority_sync");
  });

  it("checks conflicts 7 days ahead on Free and 14 on Plus", () => {
    expect(planningHorizonDays("free")).toBe(7);
    expect(planningHorizonDays("plus")).toBe(14);
    expect(read("src/lib/smart-scheduling.functions.ts")).toContain("planningHorizonDays(");
  });
});

describe("per-person Google Calendar connections", () => {
  const SHARED = "shared-owner-key";

  it("never hands the shared owner key to a non-owner", () => {
    for (const personalConfigured of [true, false]) {
      for (const personalKey of [null, "lovack_user"]) {
        const access = decideGoogleAccess({
          isOwner: false,
          sharedKey: SHARED,
          personalConfigured,
          personalKey,
        });
        expect("key" in access ? access.key : null).not.toBe(SHARED);
      }
    }
  });

  it("keeps the owner on the shared link, unchanged", () => {
    expect(
      decideGoogleAccess({ isOwner: true, sharedKey: SHARED, personalConfigured: true, personalKey: "x" }),
    ).toEqual({ mode: "owner", key: SHARED });
  });

  it("is unavailable until per-person sign-in is set up, even with a stored key", () => {
    expect(
      decideGoogleAccess({ isOwner: false, sharedKey: null, personalConfigured: false, personalKey: "k" }),
    ).toEqual({ mode: "unavailable" });
  });

  it("user B can never use user A's connection", async () => {
    const stored = new Map([["user-a", "lovack_a"]]);
    const lookups: string[] = [];
    const deps = {
      isOwner: async () => false,
      personalConfigured: () => true,
      sharedKey: () => SHARED,
      personalKey: async (id: string) => {
        lookups.push(id);
        return stored.get(id) ?? null;
      },
    };
    expect(await resolveGoogleCalendarAccess("user-a", deps)).toEqual({
      mode: "personal",
      key: "lovack_a",
    });
    expect(await resolveGoogleCalendarAccess("user-b", deps)).toEqual({ mode: "not_connected" });
    // Each lookup used only the caller's own ID.
    expect(lookups).toEqual(["user-a", "user-b"]);
  });

  it("treats a failed lookup as not connected (fail-closed)", async () => {
    const access = await resolveGoogleCalendarAccess("user-a", {
      isOwner: async () => false,
      personalConfigured: () => true,
      personalKey: async () => {
        throw new Error("db down");
      },
    });
    expect(access).toEqual({ mode: "not_connected" });
  });

  it("stores and reads keys only by the signed-in user's ID", () => {
    const fns = read("src/lib/google-calendar.functions.ts");
    expect(fns).toContain("appUserId: context.userId");
    expect(fns).toContain("saveConnectionKeyForUser(context.userId");
    expect(fns).not.toMatch(/userId:\s*data\./);
    const engine = read("src/lib/calendar.server.ts");
    expect(engine).not.toContain('process.env["GOOGLE_CALENDAR_API_KEY"]');
  });

  it("asks only for calendar access, never Gmail", () => {
    expect(GOOGLE_CALENDAR_SCOPES.join(" ")).not.toMatch(/gmail|mail\.google|contacts|drive/i);
    expect(GOOGLE_CALENDAR_SCOPES).toContain("https://www.googleapis.com/auth/calendar.events");
  });

  it("reads the sign-in result safely", () => {
    expect(parseGoogleOAuthCallback("?success=true&connector_id=google_calendar&code=abc")).toEqual({
      ok: true,
      code: "abc",
    });
    expect(parseGoogleOAuthCallback("?success=false&error=access_denied").ok).toBe(false);
    expect(parseGoogleOAuthCallback("?success=true&connector_id=google_mail&code=abc").ok).toBe(false);
    expect(parseGoogleOAuthCallback("?success=true&offline_access_allowed=false").ok).toBe(false);
  });
});

describe("Outlook sync request", () => {
  it("asks Microsoft for changes without options it rejects", async () => {
    const { outlookDeltaStartUrl, OUTLOOK_DELTA_PREFER } = await import("../src/lib/outlook.server");
    const url = outlookDeltaStartUrl("AQMk=ADAw/x");
    expect(url).toContain("/calendarView/delta?");
    expect(url).toContain("startDateTime=");
    expect(url).toContain("endDateTime=");
    expect(url).not.toMatch(/\$top|\$select|\$filter|\$orderby/);
    expect(url).toContain(encodeURIComponent("AQMk=ADAw/x"));
    expect(OUTLOOK_DELTA_PREFER).toContain("odata.maxpagesize=50");
    expect(OUTLOOK_DELTA_PREFER).toContain('outlook.timezone="UTC"');
  });
});

describe("booking links", () => {
  it("a short address can never be mistaken for a private token", () => {
    expect(isBookingSlug("jeff")).toBe(true);
    expect(isPlausibleBookingToken("jeff")).toBe(false);
    expect(isBookingSlug("a".repeat(43))).toBe(false);
    expect(isBookingSlug("../etc")).toBe(false);
  });

  it("sends the guest a confirmation from the app's own sender and records it", () => {
    const src = read("src/lib/release-a.functions.ts");
    expect(src).toContain('sendTemplateEmail("booking-confirmation"');
    expect(src).toContain("`booking-confirmation-${bookingId}`");
    expect(src).toContain("confirmation_email_state");
    expect(src).not.toMatch(/gmail/i);
  });
});

describe("getting-started checklist on Free", () => {
  const facts = { calendarConnected: true, workingHoursSet: true, bookingLinkCreated: false };
  it("does not ask a Free account to create a booking link", () => {
    expect(buildOnboardingItems({ ...facts, bookingLinksIncluded: false }).map((i) => i.id)).toEqual([
      "calendar",
      "hours",
    ]);
    expect(resolveOnboarding({ ...facts, bookingLinksIncluded: false }, null).finished).toBe(true);
    expect(buildOnboardingItems({ ...facts, bookingLinksIncluded: true })).toHaveLength(3);
  });
});

describe("search engine files", () => {
  it("lists exactly the six public pages in the sitemap", () => {
    const locs = [...read("public/sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
      "https://verolane.online/",
      "https://verolane.online/pricing",
      "https://verolane.online/trades",
      "https://verolane.online/support",
      "https://verolane.online/privacy-policy",
      "https://verolane.online/terms",
    ]);
  });

  it("blocks app and sign-in pages without blocking the privacy policy", () => {
    const robots = read("public/robots.txt").split("\n");
    for (const path of ["/auth", "/app", "/today", "/settings", "/book/", "/api/"]) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
    expect(robots).not.toContain("Disallow: /privacy");
    expect(robots).toContain("Disallow: /privacy$");
    expect(robots).toContain("Allow: /privacy-policy");
    expect(robots).toContain("Sitemap: https://verolane.online/sitemap.xml");
  });

  it("gives the home and pricing pages their own title, description and canonical", () => {
    const home = read("src/routes/index.tsx");
    const pricing = read("src/routes/pricing.tsx");
    expect(home).toContain('href: "https://verolane.online/"');
    expect(pricing).toContain('href: "https://verolane.online/pricing"');
    for (const src of [home, pricing]) {
      expect(src).toContain('"og:image", content: "https://verolane.online/og-image.png"');
      expect(src).toContain('name: "twitter:card", content: "summary_large_image"');
      expect(src).toContain('name: "twitter:description"');
    }
  });
});

describe("review fixes", () => {
  it("disconnecting Google severs event links before deleting copies, then clears the queue", () => {
    const src = read("src/lib/google-calendar.functions.ts");
    const body = src.slice(src.indexOf("export const disconnectGoogleCalendar"));
    const unlink = body.indexOf("calendar_event_id: null");
    const remove = body.indexOf('.delete()\n          .eq("user_id", context.userId)\n          .eq("source", "google_calendar")');
    const queue = body.indexOf('.from("pending_calendar_deletions")');
    expect(unlink).toBeGreaterThan(0);
    expect(remove).toBeGreaterThan(unlink);
    expect(queue).toBeGreaterThan(remove);
    expect(body).not.toContain("Promise.all");
  });

  it("the database itself refuses household sharing and learning without Plus", () => {
    const sql = read("drizzle/migrations/" + readdirSync("drizzle/migrations").find((f: string) => f.includes("plus_enforced_in_database")));
    for (const trigger of [
      "households_require_plus",
      "household_members_require_plus",
      "household_invites_require_plus",
      "appointments_require_plus_sharing",
      "learning_settings_require_plus",
    ]) {
      expect(sql).toContain(trigger);
    }
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.chronos_has_plus(uuid) FROM PUBLIC, anon, authenticated");
  });

  it("phone-calendar copies are never pushed into Google Calendar", () => {
    expect(read("src/lib/calendar.server.ts")).toContain('.neq("source", "device_calendar")');
  });
});
