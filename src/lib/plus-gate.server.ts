/**
 * Server-side enforcement of Chronos-V Plus. Every paid feature calls
 * `requirePlus` (or `assertCalendarConnectionAllowed`) in its own server
 * function, so hiding a button in the browser is never the only check.
 *
 * The plan always comes from `getBillingState` (billing.server.ts), which
 * also honours the free owner grants. Export, delete, disconnect and
 * privacy controls never call into this file.
 */
import { FREE_LIMITS, plusRequiredMessage, type PlanId, type PlusFeature } from "./billing";

export class PlusRequiredError extends Error {
  readonly feature: PlusFeature;
  constructor(feature: PlusFeature) {
    super(plusRequiredMessage(feature));
    this.name = "PlusRequiredError";
    this.feature = feature;
  }
}

type PlanDeps = { getPlan?: (userId: string) => Promise<PlanId> };

async function planFor(userId: string, deps: PlanDeps): Promise<PlanId> {
  if (deps.getPlan) return deps.getPlan(userId);
  const { getPlanForUser } = await import("./billing.server");
  return getPlanForUser(userId);
}

export async function hasPlus(userId: string, deps: PlanDeps = {}): Promise<boolean> {
  return (await planFor(userId, deps)) === "plus";
}

export async function requirePlus(
  userId: string,
  feature: PlusFeature,
  deps: PlanDeps = {},
): Promise<void> {
  if (!(await hasPlus(userId, deps))) throw new PlusRequiredError(feature);
}

/** The kinds of live calendar a person can connect. File imports don't count. */
export type CalendarProvider = "google_calendar" | "microsoft_outlook" | "device_calendar";

/** Which live calendars this person already has connected (server-side read). */
export async function connectedCalendarProviders(userId: string): Promise<CalendarProvider[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [connections, device] = await Promise.all([
    supabaseAdmin
      .from("app_user_connections")
      .select("connector_id")
      .eq("user_id", userId)
      .in("connector_id", ["google_calendar", "microsoft_outlook"]),
    supabaseAdmin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("source", "device_calendar"),
  ]);
  if (connections.error || device.error) {
    throw new Error("Your connected calendars could not be checked. Please try again.");
  }
  const found = new Set<CalendarProvider>();
  for (const row of connections.data ?? []) found.add(row.connector_id as CalendarProvider);
  if ((device.count ?? 0) > 0) found.add("device_calendar");
  return [...found];
}

/** Pure rule: may this plan add (or keep using) `provider` given what is connected? */
export function calendarConnectionAllowed(
  plan: PlanId,
  provider: CalendarProvider,
  connected: readonly CalendarProvider[],
): boolean {
  if (plan === "plus") return true;
  const others = connected.filter((p) => p !== provider);
  return others.length < FREE_LIMITS.calendarConnections;
}

/**
 * Free accounts keep one live calendar. Reconnecting or syncing the one they
 * already have is always allowed; adding a second needs Plus.
 */
export async function assertCalendarConnectionAllowed(
  userId: string,
  provider: CalendarProvider,
  deps: PlanDeps & { connected?: (userId: string) => Promise<CalendarProvider[]> } = {},
): Promise<void> {
  const plan = await planFor(userId, deps);
  if (plan === "plus") return;
  const connected = await (deps.connected ?? connectedCalendarProviders)(userId);
  if (!calendarConnectionAllowed(plan, provider, connected)) {
    throw new PlusRequiredError("unlimited_connections");
  }
}
