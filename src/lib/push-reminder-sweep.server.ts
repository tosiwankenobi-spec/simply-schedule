/**
 * Server-side push reminder sweep, run on a schedule by Supabase
 * pg_cron + pg_net (see supabase/migrations/*_push_reminder_cron.sql
 * and docs/push-reminders-cron.md). No paid scheduler: pg_cron posts
 * to /api/cron/push-reminders every 5 minutes with a secret that
 * self-provisions in the service-role-only `chronos_cron_config`
 * table (CRON_SECRET env overrides it if set).
 *
 * This mirrors the in-app sweep (notifications.functions.ts) so
 * reminders fire while the app is closed: same buildDue computation,
 * same notification_log dedupe keys (unique user_id+dedupe_key makes
 * cron/client races idempotent), same web-push payloads — task
 * reminders carry Done/Snooze actions, appointments Navigate/Snooze,
 * handled by public/chronos-sw.js. Snoozed reminders whose snooze has
 * expired are re-pushed once (claiming clears snoozed_until).
 */
import { timingSafeEqual } from "node:crypto";
import {
  DEFAULT_PREFS,
  NOTIF_COLS,
  buildDue,
  inQuietHours,
  sendEmail,
  type NotifPrefs,
} from "./notifications.server";
import { sendWebPushToUser } from "./web-push.server";

export const MAX_SWEEP_USERS_PER_RUN = 200;
const MAX_DUE_PER_USER = 20;
const SNOOZE_REDELIVERY_WINDOW_MS = 24 * 3600 * 1000;

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 100) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Minutes past local midnight in `timeZone` at `nowMs` (for quiet hours). */
export function localMinutesInTimeZone(nowMs: number, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(nowMs));
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    return hour * 60 + minute;
  } catch {
    const d = new Date(nowMs);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  }
}

/** Distinct user ids from push subscriptions, bounded per run. */
export function selectSweepUserIds(
  rows: Array<{ user_id: string }>,
  limit = MAX_SWEEP_USERS_PER_RUN,
): { userIds: string[]; truncated: boolean } {
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.user_id) seen.add(row.user_id);
  }
  const all = [...seen];
  return { userIds: all.slice(0, limit), truncated: all.length > limit };
}

/** Constant-time secret comparison; empty expected never matches. */
export function cronSecretMatches(provided: string | null, expected: string | null): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

type AdminClient = {
  from: (table: string) => any;
  auth: { admin: { getUserById: (id: string) => Promise<any> } };
};

async function adminClient(): Promise<AdminClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as never as AdminClient;
}

export type CronAuthResult = "ok" | "unauthorized" | "unconfigured";

/**
 * Fail-closed cron authentication. CRON_SECRET env wins; otherwise the
 * self-provisioned secret in chronos_cron_config (readable only by the
 * service role, and by the pg_cron job SQL that sends it). If neither
 * exists the route answers 503 and no sweep runs.
 */
export async function verifyCronSecret(
  provided: string | null,
  deps: { envSecret?: string | null; readStoredSecret?: () => Promise<string | null> } = {},
): Promise<CronAuthResult> {
  const envSecret = deps.envSecret ?? process.env["CRON_SECRET"] ?? null;
  if (envSecret) return cronSecretMatches(provided, envSecret) ? "ok" : "unauthorized";
  let stored: string | null = null;
  try {
    stored = deps.readStoredSecret
      ? await deps.readStoredSecret()
      : await (async () => {
          const admin = await adminClient();
          const { data, error } = await admin
            .from("chronos_cron_config")
            .select("secret")
            .eq("id", 1)
            .maybeSingle();
          if (error) throw error;
          return typeof data?.secret === "string" ? data.secret : null;
        })();
  } catch (error) {
    console.error("Cron secret unavailable; refusing sweep (fail-closed)", error);
    return "unconfigured";
  }
  if (!stored) return "unconfigured";
  return cronSecretMatches(provided, stored) ? "ok" : "unauthorized";
}

export type PushSweepSummary = {
  users: number;
  truncatedUsers: boolean;
  fresh: number;
  pushed: number;
  snoozedRedelivered: number;
  emailed: number;
  skippedQuiet: number;
  errors: number;
};

async function loadPrefs(
  admin: AdminClient,
  userId: string,
): Promise<(NotifPrefs & { timezone?: string | null }) | null> {
  // timezone column arrives with the cron migration; degrade gracefully
  // if this code runs before it is applied.
  const withTz = await admin
    .from("notification_prefs")
    .select(`${NOTIF_COLS},timezone`)
    .eq("user_id", userId)
    .maybeSingle();
  if (!withTz.error) return withTz.data ?? null;
  const plain = await admin
    .from("notification_prefs")
    .select(NOTIF_COLS)
    .eq("user_id", userId)
    .maybeSingle();
  if (plain.error) throw plain.error;
  return plain.data ?? null;
}

async function resolveTimeZone(
  admin: AdminClient,
  userId: string,
  prefs: { timezone?: string | null },
): Promise<string> {
  if (isValidTimeZone(prefs.timezone)) return prefs.timezone;
  // Fall back to the timezone stamped on the user's appointments.
  try {
    const { data } = await admin
      .from("appointments")
      .select("timezone")
      .eq("user_id", userId)
      .order("starts_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (isValidTimeZone(data?.timezone)) return data.timezone;
  } catch {
    // fall through to UTC
  }
  return "UTC";
}

async function sweepUser(
  admin: AdminClient,
  userId: string,
  nowMs: number,
  summary: PushSweepSummary,
): Promise<void> {
  const prefRow = await loadPrefs(admin, userId);
  const prefs: NotifPrefs & { timezone?: string | null } = prefRow ?? DEFAULT_PREFS;
  if (!prefs.push_enabled && !prefs.email_enabled) return;

  const timeZone = await resolveTimeZone(admin, userId, prefs);
  if (inQuietHours(prefs, localMinutesInTimeZone(nowMs, timeZone))) {
    summary.skippedQuiet++;
    return;
  }

  const nowIso = new Date(nowMs).toISOString();

  // 1. Re-deliver snoozed reminders whose snooze expired (Done/Snooze
  //    actions ride along in the payload via targetType). Claiming by
  //    clearing snoozed_until makes this exactly-once across runs.
  if (prefs.push_enabled) {
    const { data: snoozed } = await admin
      .from("notification_log")
      .select("id,title,body,target_type")
      .eq("user_id", userId)
      .is("seen_at", null)
      .gt("snoozed_until", new Date(nowMs - SNOOZE_REDELIVERY_WINDOW_MS).toISOString())
      .lte("snoozed_until", nowIso)
      .limit(MAX_DUE_PER_USER);
    for (const item of snoozed ?? []) {
      const { data: claimed } = await admin
        .from("notification_log")
        .update({ snoozed_until: null })
        .eq("id", item.id)
        .eq("user_id", userId)
        .lte("snoozed_until", nowIso)
        .select("id")
        .maybeSingle();
      if (!claimed) continue;
      const result = await sendWebPushToUser(userId, {
        title: item.title,
        body: item.body,
        notificationId: item.id,
        targetType: item.target_type,
      });
      summary.snoozedRedelivered++;
      summary.pushed += result.sent;
    }
  }

  // 2. Fresh due reminders — same computation and dedupe as the
  //    in-app sweep, so whichever runs first wins and neither repeats.
  const longestLeadMinutes = Math.max(26 * 60, ...prefs.appointment_lead_min);
  const horizon = new Date(nowMs + (longestLeadMinutes + 15) * 60000).toISOString();
  const [{ data: appts }, { data: tasks }, { data: lastNudge }] = await Promise.all([
    admin
      .from("appointments")
      .select(
        "id,title,starts_at,location,notes,source,commitment_type,is_all_day,travel_minutes,preparation_minutes",
      )
      .eq("user_id", userId)
      .gte("starts_at", new Date(nowMs - 60000).toISOString())
      .lte("starts_at", horizon)
      .order("starts_at")
      .limit(100),
    admin
      .from("tasks")
      .select("id,title,deadline,priority,status")
      .eq("user_id", userId)
      .neq("status", "done")
      .limit(200),
    admin
      .from("notification_log")
      .select("created_at")
      .eq("user_id", userId)
      .eq("kind", "nudge")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const due = buildDue({
    prefs,
    nowMs,
    timeZone,
    appointments: appts ?? [],
    tasks: tasks ?? [],
    lastNudgeMs: lastNudge?.created_at ? Date.parse(lastNudge.created_at) : null,
  }).slice(0, MAX_DUE_PER_USER);

  const fresh: Array<{
    id: string;
    title: string;
    body: string;
    target_type: "task" | "appointment" | "planner" | null;
  }> = [];
  for (const n of due) {
    const channels = [
      ...(prefs.push_enabled ? ["push"] : []),
      ...(prefs.email_enabled ? ["email"] : []),
    ];
    if (channels.length === 0) continue;
    const { data: inserted, error } = await admin
      .from("notification_log")
      .insert({
        user_id: userId,
        kind: n.kind,
        dedupe_key: n.dedupe_key,
        title: n.title,
        body: n.body,
        channels,
        target_type: n.target_type,
        target_id: n.target_id,
      })
      .select("id,title,body,target_type")
      .maybeSingle();
    if (error || !inserted) continue; // already delivered by client sweep
    fresh.push(inserted);
  }
  summary.fresh += fresh.length;

  if (prefs.push_enabled) {
    for (const item of fresh) {
      const result = await sendWebPushToUser(userId, {
        title: item.title,
        body: item.body,
        notificationId: item.id,
        targetType: item.target_type,
      });
      summary.pushed += result.sent;
    }
  }

  if (prefs.email_enabled && fresh.length > 0) {
    let to = prefs.email_to;
    if (!to) {
      try {
        const { data } = await admin.auth.admin.getUserById(userId);
        to = data?.user?.email ?? null;
      } catch {
        to = null;
      }
    }
    if (to) {
      const subject =
        fresh.length === 1 ? fresh[0]!.title : `${fresh.length} Chronos-V reminders`;
      const text = fresh.map((f) => `• ${f.title}\n  ${f.body}`).join("\n\n");
      const emailError = await sendEmail(to, subject, text);
      if (!emailError) {
        summary.emailed += fresh.length;
        await admin
          .from("notification_log")
          .update({ emailed_at: new Date().toISOString() })
          .in(
            "id",
            fresh.map((f) => f.id),
          );
      }
    }
  }
}

/**
 * Sweep every user with a push subscription. Bounded and sequential;
 * one user's failure never blocks the rest.
 */
export async function runPushReminderSweep(
  nowMs: number = Date.now(),
): Promise<PushSweepSummary> {
  const admin = await adminClient();
  const { data: subscriptions, error } = await admin
    .from("push_subscriptions")
    .select("user_id")
    .limit(2000);
  if (error) throw error;
  const { userIds, truncated } = selectSweepUserIds(subscriptions ?? []);

  const summary: PushSweepSummary = {
    users: userIds.length,
    truncatedUsers: truncated,
    fresh: 0,
    pushed: 0,
    snoozedRedelivered: 0,
    emailed: 0,
    skippedQuiet: 0,
    errors: 0,
  };
  for (const userId of userIds) {
    try {
      await sweepUser(admin, userId, nowMs, summary);
    } catch (userError) {
      summary.errors++;
      console.error("Push reminder sweep failed for a user", userError);
    }
  }
  return summary;
}
