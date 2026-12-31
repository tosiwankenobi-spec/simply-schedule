/**
 * Which booking reminder email is due now. Pure, so the timing rules are
 * unit tested. Reminders go to the guest: one about a day before and one
 * about an hour before.
 */

/** "morning" is the morning-of reminder used by service-call (Trades) bookings. */
export type ReminderKind = "24h" | "1h" | "morning";

const MIN = 60_000;
const HOUR = 60 * MIN;

export type ReminderInput = {
  startsAtMs: number;
  createdAtMs: number;
  nowMs: number;
  sent24h: boolean;
  sent1h: boolean;
};

export function dueReminder(input: ReminderInput): ReminderKind | null {
  const untilStart = input.startsAtMs - input.nowMs;
  // Never remind about something that has started or is about to.
  if (!Number.isFinite(untilStart) || untilStart < 5 * MIN) return null;

  // The hour-before reminder: from 75 minutes out, so one missed run of the
  // five-minute schedule still delivers it.
  if (!input.sent1h && untilStart <= 75 * MIN) return "1h";

  // The day-before reminder: only for bookings made more than 26 hours
  // ahead (someone who booked for tomorrow morning just got their
  // confirmation on screen), and not once the hour-before one is near.
  if (
    !input.sent24h &&
    untilStart <= 24 * HOUR &&
    untilStart > 2 * HOUR &&
    input.startsAtMs - input.createdAtMs >= 26 * HOUR
  ) {
    return "24h";
  }
  return null;
}

export type NoShowDecision =
  | { ok: true }
  | { ok: false; reason: "cancelled" | "already" | "not-started" | "too-old" };

export const NO_SHOW_WINDOW_DAYS = 14;

/** A booking can be marked no-show once it has started, for two weeks. */
export function canMarkNoShow(input: {
  status: string;
  startsAtMs: number;
  nowMs: number;
}): NoShowDecision {
  if (input.status === "cancelled") return { ok: false, reason: "cancelled" };
  if (input.status === "no_show") return { ok: false, reason: "already" };
  if (input.nowMs < input.startsAtMs) return { ok: false, reason: "not-started" };
  if (input.nowMs - input.startsAtMs > NO_SHOW_WINDOW_DAYS * 24 * HOUR) {
    return { ok: false, reason: "too-old" };
  }
  return { ok: true };
}

export type BookingDisplayStatus = "upcoming" | "in-progress" | "completed" | "no-show" | "cancelled";

export function bookingDisplayStatus(input: {
  status: string;
  startsAtMs: number;
  endsAtMs: number;
  nowMs: number;
}): BookingDisplayStatus {
  if (input.status === "cancelled") return "cancelled";
  if (input.status === "no_show") return "no-show";
  if (input.nowMs < input.startsAtMs) return "upcoming";
  if (input.nowMs < input.endsAtMs) return "in-progress";
  return "completed";
}
