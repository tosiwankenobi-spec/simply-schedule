/** Time-zone helpers for public booking pages and booking emails. Browser-safe. */

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 100) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The visitor's own time zone, or UTC when the browser cannot say. */
export function detectTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(zone) ? zone : "UTC";
  } catch {
    return "UTC";
  }
}

export function listTimeZones(): string[] {
  try {
    const supported = (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    if (supported && supported.length > 0) return supported.includes("UTC") ? supported : ["UTC", ...supported];
  } catch {
    /* fall through */
  }
  return [
    "UTC",
    "America/St_Johns",
    "America/Halifax",
    "America/Toronto",
    "America/Winnipeg",
    "America/Regina",
    "America/Edmonton",
    "America/Vancouver",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "Europe/London",
    "Europe/Paris",
    "Asia/Kolkata",
    "Asia/Tokyo",
    "Australia/Sydney",
  ];
}

function safeZone(timeZone: string | null | undefined): string {
  return isValidTimeZone(timeZone) ? timeZone : "UTC";
}

/** "Thursday, December 31" in the given zone. */
export function formatDayInZone(iso: string, timeZone: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone(timeZone),
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(iso));
}

/** "2:30 PM" in the given zone. */
export function formatTimeInZone(iso: string, timeZone: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone(timeZone),
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** "2026-12-31" in the given zone — groups slots by the guest's calendar day. */
export function dayKeyInZone(iso: string, timeZone: string | null | undefined): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Short zone name at that moment, e.g. "CST" or "GMT+1". */
export function zoneAbbreviation(iso: string, timeZone: string | null | undefined): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone(timeZone),
    timeZoneName: "short",
  }).formatToParts(new Date(iso));
  return parts.find((p) => p.type === "timeZoneName")?.value ?? safeZone(timeZone);
}

/** "America/Regina" -> "America / Regina (CST)". */
export function zoneLabel(timeZone: string | null | undefined, atIso: string): string {
  const zone = safeZone(timeZone);
  return `${zone.replace(/_/g, " ").replace(/\//g, " / ")} (${zoneAbbreviation(atIso, zone)})`;
}

/** "Thursday, December 31 at 2:30 PM (CST)". */
export function formatWhenInZone(iso: string, timeZone: string | null | undefined): string {
  return `${formatDayInZone(iso, timeZone)} at ${formatTimeInZone(iso, timeZone)} (${zoneAbbreviation(iso, timeZone)})`;
}
