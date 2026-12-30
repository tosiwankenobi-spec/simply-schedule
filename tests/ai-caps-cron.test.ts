import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AI_DAILY_CAPS } from "../src/lib/billing";
import {
  AiUseLimitError,
  assertAiUseAllowed,
  getBillingState,
  recordAiUse,
  verifyStripeWebhook,
  webhookConfigured,
} from "../src/lib/billing.server";
import {
  cronSecretMatches,
  isValidTimeZone,
  localMinutesInTimeZone,
  selectSweepUserIds,
  verifyCronSecret,
} from "../src/lib/push-reminder-sweep.server";

const root = path.resolve(__dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("AI daily caps (Free 30 / Plus 500), fail-closed", () => {
  it("allows up to the Free cap and refuses the action past it", async () => {
    let used = 0;
    const deps = {
      getPlan: async () => "free" as const,
      rpc: async () => ({ data: ++used, error: null }),
    };
    for (let i = 0; i < AI_DAILY_CAPS.free; i++) {
      const result = await recordAiUse("user-1", "capture_parse", deps);
      expect(result.allowed).toBe(true);
      expect(result.cap).toBe(30);
    }
    const refused = await recordAiUse("user-1", "capture_parse", deps);
    expect(refused.allowed).toBe(false);
    expect(refused.reason).toBe("cap_reached");
    await expect(assertAiUseAllowed("user-1", "capture_parse", deps)).rejects.toBeInstanceOf(
      AiUseLimitError,
    );
    await expect(assertAiUseAllowed("user-1", "capture_parse", deps)).rejects.toThrow(
      /30 free AI actions.*reset at midnight UTC.*Plus raises the limit to 500/s,
    );
  });

  it("gives Plus the 500 cap", async () => {
    const atFreeCap = await recordAiUse("user-1", "planner_plan_week", {
      getPlan: async () => "plus" as const,
      rpc: async () => ({ data: AI_DAILY_CAPS.free + 1, error: null }),
    });
    expect(atFreeCap.allowed).toBe(true);
    expect(atFreeCap.cap).toBe(500);

    const pastPlusCap = await recordAiUse("user-1", "planner_plan_week", {
      getPlan: async () => "plus" as const,
      rpc: async () => ({ data: AI_DAILY_CAPS.plus + 1, error: null }),
    });
    expect(pastPlusCap.allowed).toBe(false);
    expect(pastPlusCap.reason).toBe("cap_reached");
  });

  it("fails closed when usage recording is unavailable (migration missing)", async () => {
    const deps = {
      getPlan: async () => "free" as const,
      rpc: async () => ({
        data: null,
        error: { message: 'function public.chronos_record_ai_use does not exist' },
      }),
    };
    const result = await recordAiUse("user-1", "smart_inbox_gmail", deps);
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("unavailable");
    await expect(assertAiUseAllowed("user-1", "smart_inbox_gmail", deps)).rejects.toThrow(
      /AI is paused for a moment.*try again shortly/s,
    );

    // A null/garbage count is also refused, never treated as zero use.
    const garbage = await recordAiUse("user-1", "capture_parse", {
      getPlan: async () => "free" as const,
      rpc: async () => ({ data: null, error: null }),
    });
    expect(garbage.allowed).toBe(false);
    expect(garbage.reason).toBe("unavailable");
  });

  it("wires the gate into planner, Smart Inbox, and capture call sites", () => {
    const planner = read("src/lib/planner.functions.ts");
    for (const kind of ["planner_optimize_day", "planner_plan_task", "planner_plan_week"]) {
      expect(planner).toContain(`assertAiUseAllowed(context.userId, "${kind}")`);
    }
    expect(read("src/lib/capture.functions.ts")).toContain(
      'assertAiUseAllowed(context.userId, "capture_parse")',
    );
    // No uncapped bypass through the other AI entry points.
    expect(read("src/lib/appointments.functions.ts")).toContain('"appointment_parse"');
    expect(read("src/lib/tasks.functions.ts")).toContain('"daily_briefing"');

    // Smart Inbox: one gated action per email, before the AI request.
    const smartInboxAi = read("src/lib/smart-inbox-ai.server.ts");
    expect(smartInboxAi.indexOf("assertAiUseAllowed")).toBeGreaterThan(-1);
    expect(smartInboxAi.indexOf("assertAiUseAllowed")).toBeLessThan(
      smartInboxAi.indexOf("ai.gateway.lovable.dev"),
    );
    expect(read("src/lib/gmail-inbox.server.ts")).toContain('kind: "smart_inbox_gmail"');
    expect(read("src/lib/outlook-inbox.server.ts")).toContain('kind: "smart_inbox_outlook"');
    // A cap hit mid-scan returns partial candidates with a warning.
    expect(read("src/lib/gmail-inbox.server.ts")).toContain("warning: aiLimitError.message");
    expect(read("src/lib/outlook-inbox.server.ts")).toContain("warning: aiLimitError.message");
  });
});

describe("billing migration degrade proof", () => {
  it("plan reads Free when the subscription table is missing", async () => {
    const state = await getBillingState("user-1", {
      hasGrant: async () => false,
      configured: false,
      readRow: async () => {
        throw new Error('relation "public.chronos_subscriptions" does not exist');
      },
    });
    expect(state.plan).toBe("free");
    expect(state.status).toBe("none");
    expect(state.checkoutConfigured).toBe(false);
  });

  it("plan reads Free with no row, Plus only for an active row", async () => {
    const none = await getBillingState("user-1", {
      hasGrant: async () => false,
      configured: true,
      readRow: async () => null,
    });
    expect(none.plan).toBe("free");

    const plus = await getBillingState("user-1", {
      hasGrant: async () => false,
      configured: true,
      readRow: async () =>
        ({
          user_id: "user-1",
          plan: "plus",
          status: "active",
          stripe_customer_id: "cus_1",
          stripe_subscription_id: "sub_1",
          billing_interval: "month",
          current_period_end: null,
          cancel_at_period_end: false,
        }) as never,
    });
    expect(plus.plan).toBe("plus");
  });

  it("webhook is unconfigured/unsigned-safe without the secret", () => {
    const previous = process.env["STRIPE_WEBHOOK_SECRET"];
    delete process.env["STRIPE_WEBHOOK_SECRET"];
    try {
      expect(webhookConfigured()).toBe(false);
      expect(verifyStripeWebhook('{"type":"checkout.session.completed"}', null)).toBe(false);
      expect(
        verifyStripeWebhook('{"type":"checkout.session.completed"}', "t=1,v1=deadbeef"),
      ).toBe(false);
    } finally {
      if (previous !== undefined) process.env["STRIPE_WEBHOOK_SECRET"] = previous;
    }
    // The route answers 503 while unconfigured; pricing says opens soon.
    const route = read("src/routes/api/stripe-webhook.ts");
    expect(route).toContain("status: 503");
    expect(read("src/routes/pricing.tsx")).toContain("Plus checkout opens soon");
  });
});

describe("push reminder cron sweep", () => {
  it("computes local minutes for quiet hours across timezones", () => {
    const now = Date.parse("2026-12-18T02:30:00Z"); // 20:30 previous day in Regina (UTC-6)
    expect(localMinutesInTimeZone(now, "America/Regina")).toBe(20 * 60 + 30);
    expect(localMinutesInTimeZone(now, "UTC")).toBe(2 * 60 + 30);
    expect(isValidTimeZone("America/Regina")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone(null)).toBe(false);
  });

  it("dedupes and bounds sweep users", () => {
    const rows = [
      { user_id: "a" },
      { user_id: "a" },
      { user_id: "b" },
      { user_id: "c" },
    ];
    expect(selectSweepUserIds(rows)).toEqual({ userIds: ["a", "b", "c"], truncated: false });
    expect(selectSweepUserIds(rows, 2)).toEqual({ userIds: ["a", "b"], truncated: true });
  });

  it("authenticates the cron secret fail-closed", async () => {
    expect(cronSecretMatches("s3cret", "s3cret")).toBe(true);
    expect(cronSecretMatches("wrong", "s3cret")).toBe(false);
    expect(cronSecretMatches(null, "s3cret")).toBe(false);
    expect(cronSecretMatches("s3cret", null)).toBe(false);
    expect(cronSecretMatches("", "")).toBe(false);

    await expect(
      verifyCronSecret("abc", { envSecret: "abc" }),
    ).resolves.toBe("ok");
    await expect(
      verifyCronSecret("nope", { envSecret: "abc" }),
    ).resolves.toBe("unauthorized");
    await expect(
      verifyCronSecret("abc", {
        envSecret: null,
        readStoredSecret: async () => "abc",
      }),
    ).resolves.toBe("ok");
    // No secret anywhere (migration not applied) -> unconfigured, no sweep.
    await expect(
      verifyCronSecret("abc", {
        envSecret: null,
        readStoredSecret: async () => null,
      }),
    ).resolves.toBe("unconfigured");
    await expect(
      verifyCronSecret("abc", {
        envSecret: null,
        readStoredSecret: async () => {
          throw new Error('relation "public.chronos_cron_config" does not exist');
        },
      }),
    ).resolves.toBe("unconfigured");
  });

  it("schedules via pg_cron + pg_net with the stored secret, no paid service", () => {
    const migration = read("supabase/migrations/20261218010000_push_reminder_cron.sql");
    expect(migration).toContain("chronos_v_push_reminders");
    expect(migration).toContain("'*/5 * * * *'");
    expect(migration).toContain("net.http_post");
    expect(migration).toContain("https://verolane.online/api/cron/push-reminders");
    expect(migration).toContain("x-chronos-cron-secret");
    expect(migration).toContain("chronos_cron_config");
    expect(migration).toContain("REVOKE ALL ON public.chronos_cron_config FROM authenticated");
    expect(migration).toContain("notification_prefs");
    expect(migration).toContain("timezone");

    const route = read("src/routes/api/cron/push-reminders.ts");
    expect(route).toContain('createFileRoute("/api/cron/push-reminders")');
    expect(route).toContain("status: 503");
    expect(route).toContain("status: 401");

    // Done/Snooze ride along: sweep payloads carry notificationId +
    // targetType, and snoozed reminders are re-delivered exactly once.
    const sweep = read("src/lib/push-reminder-sweep.server.ts");
    expect(sweep).toContain("snoozedRedelivered");
    expect(sweep).toContain("notificationId: item.id");
    expect(sweep).toContain("targetType: item.target_type");
    const sw = read("public/chronos-sw.js");
    expect(sw).toContain('"done"');
    expect(sw).toContain('"snooze"');
  });
});
