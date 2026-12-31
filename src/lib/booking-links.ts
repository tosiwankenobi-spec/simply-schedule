/**
 * Private availability booking links: slot maths only. A link shows free
 * times — never event titles — and a slot is only bookable if it is still
 * free when the guest confirms (re-checked on the server).
 */

export type BookingLinkConfig = {
  durationMin: number;
  bufferMin: number;
  daysAhead: number;
  /** Local minutes past midnight the bookable day opens/closes. */
  workStartMin: number;
  workEndMin: number;
  /** Creator's Date#getTimezoneOffset(): minutes UTC is ahead of local. */
  tzOffsetMin: number;
};

export type BusyInterval = { startsAtMs: number; endsAtMs: number };
export type BookingSlot = { startsAt: string; endsAt: string };

export const DEFAULT_BOOKING_CONFIG: BookingLinkConfig = {
  durationMin: 30,
  bufferMin: 10,
  daysAhead: 14,
  workStartMin: 9 * 60,
  workEndMin: 17 * 60,
  tzOffsetMin: 0,
};

export function normalizeBookingConfig(
  input: Partial<BookingLinkConfig>,
): BookingLinkConfig {
  const clamp = (v: number | undefined, fallback: number, min: number, max: number) =>
    Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v!))) : fallback;
  const workStartMin = clamp(input.workStartMin, DEFAULT_BOOKING_CONFIG.workStartMin, 0, 1439);
  let workEndMin = clamp(input.workEndMin, DEFAULT_BOOKING_CONFIG.workEndMin, 1, 1440);
  if (workEndMin <= workStartMin) workEndMin = Math.min(1440, workStartMin + 60);
  return {
    // Up to 8 hours: service calls (for example a move-out clean) run long.
    durationMin: clamp(input.durationMin, 30, 10, 480),
    bufferMin: clamp(input.bufferMin, 10, 0, 120),
    daysAhead: clamp(input.daysAhead, 14, 1, 60),
    workStartMin,
    workEndMin,
    tzOffsetMin: clamp(input.tzOffsetMin, 0, -900, 900),
  };
}

/**
 * Free slots starting at least `minNoticeMin` from now, on the creator's
 * local clock, skipping busy intervals (expanded by the buffer).
 */
export function generateBookingSlots(
  config: BookingLinkConfig,
  busy: BusyInterval[],
  nowMs: number,
  minNoticeMin = 120,
  /** Minutes between offered start times; by default one slot after another. */
  stepOverrideMin?: number,
): BookingSlot[] {
  const cfg = normalizeBookingConfig(config);
  const slots: BookingSlot[] = [];
  const stepMin =
    stepOverrideMin && stepOverrideMin >= 5 ? Math.round(stepOverrideMin) : cfg.durationMin + cfg.bufferMin;
  const earliest = nowMs + minNoticeMin * 60000;

  // Local midnight (creator clock) for today, as a UTC instant.
  const localNow = new Date(nowMs - cfg.tzOffsetMin * 60000);
  const localMidnightUtcMs =
    Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate()) +
    cfg.tzOffsetMin * 60000;

  for (let day = 0; day < cfg.daysAhead; day++) {
    const dayStart = localMidnightUtcMs + day * 86400000;
    for (
      let minute = cfg.workStartMin;
      minute + cfg.durationMin <= cfg.workEndMin;
      minute += stepMin
    ) {
      const startsAtMs = dayStart + minute * 60000;
      const endsAtMs = startsAtMs + cfg.durationMin * 60000;
      if (startsAtMs < earliest) continue;
      const blocked = busy.some(
        (b) =>
          startsAtMs < b.endsAtMs + cfg.bufferMin * 60000 &&
          endsAtMs > b.startsAtMs - cfg.bufferMin * 60000,
      );
      if (!blocked) {
        slots.push({
          startsAt: new Date(startsAtMs).toISOString(),
          endsAt: new Date(endsAtMs).toISOString(),
        });
      }
    }
  }
  return slots;
}

export function slotIsFree(
  config: BookingLinkConfig,
  busy: BusyInterval[],
  startsAtMs: number,
): boolean {
  const cfg = normalizeBookingConfig(config);
  const endsAtMs = startsAtMs + cfg.durationMin * 60000;
  return !busy.some(
    (b) =>
      startsAtMs < b.endsAtMs + cfg.bufferMin * 60000 &&
      endsAtMs > b.startsAtMs - cfg.bufferMin * 60000,
  );
}

/** Tokens are 32+ chars of base64url; anything else never reaches the DB. */
/** A short, owner-assigned booking address such as "jeff" (never token-length). */
export function isBookingSlug(value: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,30}$/.test(value.toLowerCase());
}

export function isPlausibleBookingToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{32,128}$/.test(token);
}
