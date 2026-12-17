/**
 * Preparation assistant: for the next appointment, work out when to start
 * getting ready, when to leave, and a short checklist inferred from the
 * title/location/notes. Builds on travel-intelligence leave-by maths.
 */
import {
  calculateTravelGuidance,
  isOnlineLocation,
  type TravelAppointment,
  type TravelPreferences,
  DEFAULT_TRAVEL_PREFERENCES,
} from "./travel-intelligence";

export type PrepAppointment = TravelAppointment & { notes?: string | null };

export type PrepStep = {
  id: string;
  label: string;
  /** Minutes before departure (or before start, online) to do this. */
  minutesBeforeLeave: number;
  done: boolean;
};

export type PreparationPlan = {
  appointmentId: string;
  title: string;
  startsAt: string;
  location: string | null;
  online: boolean;
  /** When to start getting ready (ISO). */
  prepareAt: string;
  /** When to walk out the door (ISO); null for online. */
  leaveAt: string | null;
  minutesUntilLeave: number | null;
  minutesUntilStart: number;
  status: "upcoming" | "prepare" | "leave_now" | "started";
  travelMinutes: number | null;
  checklist: PrepStep[];
  headline: string;
};

const CHECKLIST_RULES: Array<{ pattern: RegExp; label: string; before: number }> = [
  { pattern: /passport|visa|border|flight|airport/i, label: "Passport / travel documents", before: 30 },
  { pattern: /doctor|dentist|clinic|medical|hospital|appointment/i, label: "Health card and medication list", before: 15 },
  { pattern: /interview|meeting|presentation|pitch|review/i, label: "Notes and questions ready", before: 20 },
  { pattern: /laptop|computer|work|office/i, label: "Laptop and charger", before: 10 },
  { pattern: /gym|run|swim|workout|soccer|hockey/i, label: "Kit bag packed", before: 15 },
  { pattern: /school|kids|pickup|drop.?off/i, label: "Bags, forms and snacks", before: 15 },
  { pattern: /grocer|shop|store|market/i, label: "Shopping list and bags", before: 5 },
  { pattern: /bank|lawyer|notary|government|service canada|cra/i, label: "Photo ID and paperwork", before: 20 },
];

export function buildChecklist(appt: PrepAppointment): PrepStep[] {
  const haystack = `${appt.title} ${appt.location ?? ""} ${appt.notes ?? ""}`;
  const steps: PrepStep[] = [];
  for (const rule of CHECKLIST_RULES) {
    if (rule.pattern.test(haystack)) {
      steps.push({
        id: rule.label.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        label: rule.label,
        minutesBeforeLeave: rule.before,
        done: false,
      });
    }
  }
  if (isOnlineLocation(appt.location)) {
    steps.push(
      { id: "join-link", label: "Open the meeting link and test audio/video", minutesBeforeLeave: 10, done: false },
      { id: "quiet-space", label: "Quiet space, water, notifications silenced", minutesBeforeLeave: 5, done: false },
    );
  } else if (appt.location?.trim()) {
    steps.push(
      { id: "keys-wallet-phone", label: "Keys, wallet, phone", minutesBeforeLeave: 5, done: false },
      { id: "weather", label: "Check weather and dress for it", minutesBeforeLeave: 10, done: false },
    );
  }
  return steps
    .sort((a, b) => b.minutesBeforeLeave - a.minutesBeforeLeave)
    .slice(0, 6);
}

export function buildPreparationPlan(
  appt: PrepAppointment,
  preferences: TravelPreferences = DEFAULT_TRAVEL_PREFERENCES,
  nowMs = Date.now(),
): PreparationPlan | null {
  const startMs = Date.parse(appt.starts_at);
  if (!Number.isFinite(startMs) || appt.is_all_day) return null;
  const online = isOnlineLocation(appt.location);
  const guidance = calculateTravelGuidance(appt, preferences, nowMs);
  const prepMinutes = Math.max(
    5,
    appt.preparation_minutes ?? preferences.default_prep_min ?? 10,
  );

  const leaveAtMs = guidance ? Date.parse(guidance.leaveAt) : null;
  const prepareAtMs = guidance
    ? Date.parse(guidance.prepareAt)
    : startMs - prepMinutes * 60000;
  const status: PreparationPlan["status"] =
    nowMs >= startMs
      ? "started"
      : leaveAtMs !== null && nowMs >= leaveAtMs
        ? "leave_now"
        : nowMs >= prepareAtMs
          ? "prepare"
          : "upcoming";
  const minutesUntilLeave =
    leaveAtMs !== null ? Math.ceil((leaveAtMs - nowMs) / 60000) : null;
  const minutesUntilStart = Math.ceil((startMs - nowMs) / 60000);

  const headline =
    status === "started"
      ? `${appt.title} has started.`
      : status === "leave_now"
        ? `Leave now for ${appt.title}.`
        : status === "prepare"
          ? `Start getting ready for ${appt.title}${minutesUntilLeave !== null ? ` — leave in ${minutesUntilLeave} min` : ""}.`
          : online
            ? `${appt.title} in ${minutesUntilStart} min — join from where you are.`
            : minutesUntilLeave !== null
              ? `Leave in ${minutesUntilLeave} min for ${appt.title}.`
              : `${appt.title} in ${minutesUntilStart} min.`;

  return {
    appointmentId: appt.id,
    title: appt.title,
    startsAt: new Date(startMs).toISOString(),
    location: appt.location?.trim() || null,
    online,
    prepareAt: new Date(prepareAtMs).toISOString(),
    leaveAt: leaveAtMs !== null ? new Date(leaveAtMs).toISOString() : null,
    minutesUntilLeave,
    minutesUntilStart,
    status,
    travelMinutes: guidance?.travelMinutes ?? null,
    checklist: buildChecklist(appt),
    headline,
  };
}

/** The next appointment worth preparing for (not all-day, not long past). */
export function nextPreparatable<T extends PrepAppointment>(
  appointments: T[],
  nowMs = Date.now(),
): T | null {
  return (
    appointments
      .filter((a) => !a.is_all_day && Date.parse(a.starts_at) > nowMs - 30 * 60000)
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0] ?? null
  );
}
