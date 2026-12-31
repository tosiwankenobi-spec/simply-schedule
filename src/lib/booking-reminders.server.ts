/**
 * Booking reminder emails for guests, run from the existing five-minute
 * schedule (/api/cron/push-reminders). Each booking is read when the email
 * leaves, so a booking the host removed or moved is handled correctly.
 *
 * No duplicates: a reminder is claimed in the database first (only one
 * run can set reminder_*_sent_at from empty), and the send carries an
 * idempotency key per booking and reminder, so a retried send is dropped
 * by the email service. A failed send releases the claim for the next run.
 */
import { dueReminder, type ReminderKind } from "./booking-reminders";
import { formatWhenInZone } from "./booking-time";
import { dueTradesReminder, normalizeTradesSettings } from "./trades";

export type ReminderBooking = {
  id: string;
  linkTitle: string;
  durationMin: number;
  guestName: string;
  guestEmail: string;
  guestTimezone: string | null;
  startsAt: string;
  createdAt: string;
  appointmentId: string | null;
  sent24h: boolean;
  sent1h: boolean;
  sentMorning?: boolean;
  /** Set for service-call (Trades) bookings: the owner's reminder switches. */
  trades?: {
    dayBeforeOn: boolean;
    morningOfOn: boolean;
    timeZone: string;
    businessName: string;
    policyText: string;
  };
};

export type ReminderStore = {
  listCandidates: (nowMs: number) => Promise<ReminderBooking[]>;
  /** Current start of the linked schedule entry; null when the host removed it. */
  appointmentStart: (appointmentId: string) => Promise<string | null>;
  markCancelled: (bookingId: string) => Promise<void>;
  /** True only for the one caller that wins the claim. */
  claim: (bookingId: string, kind: ReminderKind) => Promise<boolean>;
  release: (bookingId: string, kind: ReminderKind, error: string) => Promise<void>;
  noteSuppressed: (bookingId: string) => Promise<void>;
};

export type ReminderSend = (input: {
  to: string;
  idempotencyKey: string;
  templateData: Record<string, unknown>;
}) => Promise<{ sent: boolean }>;

export type ReminderSweepSummary = {
  checked: number;
  sent: number;
  suppressed: number;
  cancelled: number;
  failed: number;
};

export async function processBookingReminders(
  store: ReminderStore,
  send: ReminderSend,
  nowMs: number,
): Promise<ReminderSweepSummary> {
  const summary: ReminderSweepSummary = { checked: 0, sent: 0, suppressed: 0, cancelled: 0, failed: 0 };
  for (const booking of await store.listCandidates(nowMs)) {
    summary.checked += 1;
    let startsAt = booking.startsAt;
    if (booking.appointmentId) {
      const current = await store.appointmentStart(booking.appointmentId);
      if (current === null) {
        // The host removed it from their schedule: no reminder.
        await store.markCancelled(booking.id);
        summary.cancelled += 1;
        continue;
      }
      startsAt = current;
    }
    const kind = booking.trades
      ? dueTradesReminder({
          startsAtMs: Date.parse(startsAt),
          createdAtMs: Date.parse(booking.createdAt),
          nowMs,
          sentDayBefore: booking.sent24h,
          sentMorning: Boolean(booking.sentMorning),
          dayBeforeOn: booking.trades.dayBeforeOn,
          morningOfOn: booking.trades.morningOfOn,
          timeZone: booking.trades.timeZone,
        })
      : dueReminder({
          startsAtMs: Date.parse(startsAt),
          createdAtMs: Date.parse(booking.createdAt),
          nowMs,
          sent24h: booking.sent24h,
          sent1h: booking.sent1h,
        });
    if (!kind) continue;
    if (!(await store.claim(booking.id, kind))) continue;
    try {
      const result = await send({
        to: booking.guestEmail,
        idempotencyKey: `booking-reminder-${kind}-${booking.id}`,
        templateData: {
          guestName: booking.guestName,
          bookingTitle: booking.linkTitle,
          whenLabel: formatWhenInZone(startsAt, booking.guestTimezone),
          durationMin: booking.durationMin,
          kind,
          ...(booking.trades
            ? { businessName: booking.trades.businessName, policyText: booking.trades.policyText }
            : {}),
        },
      });
      if (result.sent) summary.sent += 1;
      else {
        summary.suppressed += 1;
        await store.noteSuppressed(booking.id);
      }
    } catch (error) {
      summary.failed += 1;
      await store.release(
        booking.id,
        kind,
        error instanceof Error ? error.message.slice(0, 300) : "Reminder email failed",
      );
    }
  }
  return summary;
}

type Row = Record<string, unknown>;
type Query = PromiseLike<{ data: unknown; error: { message: string } | null }> & {
  eq: (c: string, v: unknown) => Query;
  is: (c: string, v: unknown) => Query;
  gte: (c: string, v: unknown) => Query;
  lte: (c: string, v: unknown) => Query;
  in: (c: string, v: unknown[]) => Query;
  or: (f: string) => Query;
  order: (c: string, o?: Record<string, unknown>) => Query;
  limit: (n: number) => Query;
  select: (c: string) => Query;
  maybeSingle: () => Promise<{ data: Row | null; error: { message: string } | null }>;
};
type Table = { select: (c: string) => Query; update: (r: Row) => Query };

const COLUMN: Record<ReminderKind, string> = {
  "24h": "reminder_24h_sent_at",
  "1h": "reminder_1h_sent_at",
  morning: "reminder_morning_sent_at",
};

export async function runBookingReminderSweep(nowMs = Date.now()): Promise<ReminderSweepSummary> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { sendTemplateEmail } = await import("./email-templates/send-email");
  const table = (name: string) => (supabaseAdmin as unknown as { from: (n: string) => Table }).from(name);

  const store: ReminderStore = {
    listCandidates: async (now) => {
      const { data, error } = await table("bookings")
        .select(
          "id,link_id,user_id,guest_name,guest_email,guest_timezone,starts_at,created_at,appointment_id,reminder_24h_sent_at,reminder_1h_sent_at,reminder_morning_sent_at,service_name,service_duration_min",
        )
        .eq("status", "confirmed")
        // An hour back so a booking the host moved later is still seen.
        .gte("starts_at", new Date(now - 60 * 60_000).toISOString())
        .lte("starts_at", new Date(now + 25 * 60 * 60_000).toISOString())
        .or("reminder_24h_sent_at.is.null,reminder_1h_sent_at.is.null")
        .order("starts_at", { ascending: true })
        .limit(200);
      if (error) throw new Error(error.message);
      const rows = (data as Row[] | null) ?? [];
      if (rows.length === 0) return [];
      const linkIds = [...new Set(rows.map((r) => String(r["link_id"])))];
      const { data: links, error: linkError } = await table("booking_links")
        .select("id,title,duration_min,trades")
        .in("id", linkIds);
      if (linkError) throw new Error(linkError.message);
      const byId = new Map(((links as Row[] | null) ?? []).map((l) => [String(l["id"]), l]));
      // Service-call links follow their owner's reminder switches.
      const tradesOwners = [
        ...new Set(
          rows
            .filter((r) => byId.get(String(r["link_id"]))?.["trades"] === true)
            .map((r) => String(r["user_id"])),
        ),
      ];
      const settingsByUser = new Map<string, Row>();
      if (tradesOwners.length > 0) {
        const { data: settingRows, error: settingsError } = await table("trades_settings")
          .select("*")
          .in("user_id", tradesOwners);
        if (settingsError) throw new Error(settingsError.message);
        for (const row of (settingRows as Row[] | null) ?? []) settingsByUser.set(String(row["user_id"]), row);
      }
      return rows.map((r) => {
        const link = byId.get(String(r["link_id"]));
        const isTrades = link?.["trades"] === true;
        const settings = isTrades ? normalizeTradesSettings(settingsByUser.get(String(r["user_id"]))) : null;
        return {
          id: String(r["id"]),
          linkTitle: String(
            (isTrades ? r["service_name"] : null) ?? link?.["title"] ?? "Your booking",
          ),
          durationMin: Number(
            (isTrades ? r["service_duration_min"] : null) ?? link?.["duration_min"] ?? 0,
          ),
          sentMorning: Boolean(r["reminder_morning_sent_at"]),
          ...(settings
            ? {
                trades: {
                  dayBeforeOn: settings.emailDayBefore,
                  morningOfOn: settings.emailMorningOf,
                  timeZone: settings.timezone,
                  businessName: settings.businessName,
                  policyText: settings.policyText,
                },
              }
            : {}),
          guestName: String(r["guest_name"] ?? ""),
          guestEmail: String(r["guest_email"] ?? ""),
          guestTimezone: (r["guest_timezone"] as string | null) ?? null,
          startsAt: String(r["starts_at"]),
          createdAt: String(r["created_at"]),
          appointmentId: (r["appointment_id"] as string | null) ?? null,
          sent24h: Boolean(r["reminder_24h_sent_at"]),
          sent1h: Boolean(r["reminder_1h_sent_at"]),
        };
      });
    },
    appointmentStart: async (appointmentId) => {
      const { data, error } = await table("appointments")
        .select("starts_at")
        .eq("id", appointmentId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ? String(data["starts_at"]) : null;
    },
    markCancelled: async (bookingId) => {
      await table("bookings")
        .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
        .eq("id", bookingId)
        .eq("status", "confirmed");
    },
    claim: async (bookingId, kind) => {
      const { data, error } = await table("bookings")
        .update({ [COLUMN[kind]]: new Date().toISOString(), reminder_last_error: null })
        .eq("id", bookingId)
        .eq("status", "confirmed")
        .is(COLUMN[kind], null)
        .select("id");
      if (error) throw new Error(error.message);
      return ((data as Row[] | null) ?? []).length === 1;
    },
    release: async (bookingId, kind, message) => {
      await table("bookings")
        .update({ [COLUMN[kind]]: null, reminder_last_error: message })
        .eq("id", bookingId);
    },
    noteSuppressed: async (bookingId) => {
      await table("bookings")
        .update({ reminder_last_error: "Guest has turned off emails from Chronos-V." })
        .eq("id", bookingId);
    },
  };

  return processBookingReminders(
    store,
    async ({ to, idempotencyKey, templateData }) => {
      const result = await sendTemplateEmail("booking-reminder", to, { templateData, idempotencyKey });
      return { sent: result.sent };
    },
    nowMs,
  );
}
