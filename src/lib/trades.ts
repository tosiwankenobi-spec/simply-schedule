/**
 * Chronos-V for Trades (cleaners first): service templates, travel buffer,
 * booking-page branding and reminder timing. Pure and browser-safe, so the
 * rules are unit tested. Service-call pages reuse the existing booking links.
 */
import { normalizeBookingConfig, type BookingLinkConfig, type BookingSlot } from "./booking-links";
import type { ReminderKind } from "./booking-reminders";
import { dayKeyInZone, isValidTimeZone } from "./booking-time";

export const DEFAULT_TRADES_POLICY =
  "Please give us as much notice as you can if you need to reschedule. Missed appointments may affect future booking priority.";
export const DEFAULT_TRADES_TIME_ZONE = "America/Regina";
export const TRAVEL_BUFFER_CHOICES = [0, 15, 30, 45, 60] as const;
export const DEFAULT_TRAVEL_BUFFER_MIN = 30;
export const TRADES_BOOKING_HEADING = "Book a service call";
/** Service-call start times are offered every half hour. */
export const TRADES_SLOT_STEP_MIN = 30;
export const MAX_SERVICE_TEMPLATES = 12;
export const TRADES_TIME_ZONES = [
  "America/St_Johns",
  "America/Halifax",
  "America/Toronto",
  "America/Winnipeg",
  "America/Regina",
  "America/Edmonton",
  "America/Vancouver",
] as const;

export type ServiceTemplate = { id: string; name: string; durationMin: number; enabled: boolean };

export const DEFAULT_SERVICE_TEMPLATES: ServiceTemplate[] = [
  { id: "standard", name: "Standard clean", durationMin: 120, enabled: true },
  { id: "deep", name: "Deep clean", durationMin: 240, enabled: true },
  { id: "move-out", name: "Move-out clean", durationMin: 300, enabled: true },
  { id: "recurring", name: "Recurring clean", durationMin: 120, enabled: true },
];

export type TradesSettings = {
  businessName: string;
  logoUrl: string;
  phone: string;
  intro: string;
  serviceArea: string;
  radiusKm: number | null;
  communities: string[];
  travelBufferMin: number;
  emailConfirmation: boolean;
  emailDayBefore: boolean;
  emailMorningOf: boolean;
  timezone: string;
  policyText: string;
  templates: ServiceTemplate[];
};

export function defaultTradesSettings(accountTimeZone?: string | null): TradesSettings {
  return {
    businessName: "",
    logoUrl: "",
    phone: "",
    intro: "",
    serviceArea: "",
    radiusKm: null,
    communities: [],
    travelBufferMin: DEFAULT_TRAVEL_BUFFER_MIN,
    emailConfirmation: true,
    emailDayBefore: true,
    emailMorningOf: true,
    timezone: isValidTimeZone(accountTimeZone) ? accountTimeZone : DEFAULT_TRADES_TIME_ZONE,
    policyText: DEFAULT_TRADES_POLICY,
    templates: DEFAULT_SERVICE_TEMPLATES.map((t) => ({ ...t })),
  };
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export function normalizeTravelBuffer(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return (TRAVEL_BUFFER_CHOICES as readonly number[]).includes(n) ? n : DEFAULT_TRAVEL_BUFFER_MIN;
}

/** Only https image links are shown on a public page. */
export function normalizeLogoUrl(value: unknown): string {
  const url = text(value, 500);
  return /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : "";
}

export function normalizeTemplates(input: unknown): ServiceTemplate[] {
  if (!Array.isArray(input)) return DEFAULT_SERVICE_TEMPLATES.map((t) => ({ ...t }));
  const seen = new Set<string>();
  const out: ServiceTemplate[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const name = text(row["name"], 60);
    const id = text(row["id"], 40).replace(/[^A-Za-z0-9_-]/g, "");
    const duration = Math.round(Number(row["durationMin"]));
    if (!name || !id || seen.has(id) || !Number.isFinite(duration)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      durationMin: Math.min(480, Math.max(15, duration)),
      enabled: row["enabled"] !== false,
    });
    if (out.length >= MAX_SERVICE_TEMPLATES) break;
  }
  return out;
}

/** Turns a stored row (or nothing) into complete settings with the defaults. */
export function normalizeTradesSettings(
  row: Record<string, unknown> | null | undefined,
  accountTimeZone?: string | null,
): TradesSettings {
  const base = defaultTradesSettings(accountTimeZone);
  if (!row) return base;
  const radius = Math.round(Number(row["radius_km"]));
  const policy = text(row["policy_text"], 600);
  return {
    businessName: text(row["business_name"], 80),
    logoUrl: normalizeLogoUrl(row["logo_url"]),
    phone: text(row["phone"], 30),
    intro: text(row["intro"], 400),
    serviceArea: text(row["service_area"], 200),
    radiusKm: row["radius_km"] != null && Number.isFinite(radius) && radius > 0 ? Math.min(500, radius) : null,
    communities: Array.isArray(row["communities"])
      ? (row["communities"] as unknown[]).map((c) => text(c, 60)).filter(Boolean).slice(0, 30)
      : [],
    travelBufferMin: normalizeTravelBuffer(row["travel_buffer_min"]),
    emailConfirmation: row["email_confirmation"] !== false,
    emailDayBefore: row["email_day_before"] !== false,
    emailMorningOf: row["email_morning_of"] !== false,
    timezone: isValidTimeZone(row["timezone"]) ? row["timezone"] : base.timezone,
    policyText: policy || DEFAULT_TRADES_POLICY,
    templates: normalizeTemplates(row["templates"]),
  };
}

export function tradesSettingsToRow(settings: TradesSettings): Record<string, unknown> {
  return {
    business_name: settings.businessName,
    logo_url: settings.logoUrl || null,
    phone: settings.phone || null,
    intro: settings.intro,
    service_area: settings.serviceArea,
    radius_km: settings.radiusKm,
    communities: settings.communities,
    travel_buffer_min: settings.travelBufferMin,
    email_confirmation: settings.emailConfirmation,
    email_day_before: settings.emailDayBefore,
    email_morning_of: settings.emailMorningOf,
    timezone: settings.timezone,
    policy_text: settings.policyText,
    templates: settings.templates,
  };
}

export function enabledTemplates(settings: TradesSettings): ServiceTemplate[] {
  return settings.templates.filter((t) => t.enabled);
}

/**
 * The slot rules for one service: its own length, with the travel buffer kept
 * clear before and after every other entry in the schedule.
 */
export function tradesSlotConfig(
  base: BookingLinkConfig,
  template: Pick<ServiceTemplate, "durationMin">,
  travelBufferMin: number,
): BookingLinkConfig {
  return normalizeBookingConfig({
    ...base,
    durationMin: template.durationMin,
    bufferMin: normalizeTravelBuffer(travelBufferMin),
  });
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} ${h === 1 ? "hour" : "hours"}` : `${h} h ${m} min`;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
/** The morning-of reminder goes out from 7:00 in the business's time zone. */
export const MORNING_REMINDER_HOUR = 7;

function localHour(ms: number, timeZone: string): number {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" })
    .formatToParts(new Date(ms))
    .find((p) => p.type === "hour")?.value;
  return Number(part ?? 0);
}

export type TradesReminderInput = {
  startsAtMs: number;
  createdAtMs: number;
  nowMs: number;
  sentDayBefore: boolean;
  sentMorning: boolean;
  dayBeforeOn: boolean;
  morningOfOn: boolean;
  timeZone: string;
};

/** Which service-call reminder email is due now, honouring the owner's switches. */
export function dueTradesReminder(input: TradesReminderInput): ReminderKind | null {
  const untilStart = input.startsAtMs - input.nowMs;
  if (!Number.isFinite(untilStart) || untilStart < 5 * MIN) return null;
  const zone = isValidTimeZone(input.timeZone) ? input.timeZone : DEFAULT_TRADES_TIME_ZONE;
  const sameDay =
    dayKeyInZone(new Date(input.nowMs).toISOString(), zone) ===
    dayKeyInZone(new Date(input.startsAtMs).toISOString(), zone);

  // Morning of: from 7:00 local on the day, unless it was booked moments ago
  // or is about to start.
  if (
    input.morningOfOn &&
    !input.sentMorning &&
    sameDay &&
    localHour(input.nowMs, zone) >= MORNING_REMINDER_HOUR &&
    untilStart >= 30 * MIN &&
    input.startsAtMs - input.createdAtMs >= 3 * HOUR
  ) {
    return "morning";
  }
  // Day before: within 24 hours but not yet the day itself, for bookings
  // made more than 26 hours ahead.
  if (
    input.dayBeforeOn &&
    !input.sentDayBefore &&
    !sameDay &&
    untilStart <= 24 * HOUR &&
    input.startsAtMs - input.createdAtMs >= 26 * HOUR
  ) {
    return "24h";
  }
  return null;
}

export type PublicTradesService = { id: string; name: string; durationMin: number; slots: BookingSlot[] };
export type PublicTradesPage = {
  businessName: string;
  logoUrl: string;
  phone: string;
  intro: string;
  serviceArea: string;
  radiusKm: number | null;
  communities: string[];
  policyText: string;
  travelBufferMin: number;
  emailReminders: boolean;
  services: PublicTradesService[];
};

/** What a guest must fill in for a service call; returns the first problem. */
export function validateServiceCallGuest(input: {
  serviceId?: string | undefined;
  guestPhone?: string | undefined;
  serviceAddress?: string | undefined;
}): string | null {
  if (!input.serviceId) return "Choose a service.";
  if ((input.guestPhone ?? "").replace(/\D/g, "").length < 7) return "Enter a phone number we can reach you on.";
  if ((input.serviceAddress ?? "").trim().length < 5) return "Enter the address for the service.";
  return null;
}
