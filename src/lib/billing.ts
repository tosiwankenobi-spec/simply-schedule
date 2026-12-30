/**
 * Chronos-V Plus billing — shared, browser-safe plan definitions.
 *
 * Prices are defined here once and sent to Stripe as inline `price_data`
 * (the Vocalis pattern), so no Stripe Product/Price objects need to be
 * created in the dashboard before checkout can work. The server is the
 * only place that talks to Stripe; see billing.server.ts.
 *
 * Guardrail (Jeff, 2026-12-17): trust basics are never paywalled.
 * Export, account/data deletion, disconnecting Google/Microsoft, and
 * privacy controls stay free on every plan, forever.
 */

export type PlanId = "free" | "plus";
export type BillingInterval = "month" | "year";

export const PLUS_PRICES: Record<
  BillingInterval,
  { amountCents: number; currency: "cad"; label: string; per: string }
> = {
  month: { amountCents: 999, currency: "cad", label: "CA$9.99", per: "month" },
  year: { amountCents: 7900, currency: "cad", label: "CA$79", per: "year" },
};

export const PLUS_PRODUCT_NAME = "Chronos-V Plus";

/** Shown wherever a Plus price is shown; checkout adds tax automatically. */
export const PLUS_TAX_NOTE =
  "Prices are in Canadian dollars (CAD) and do not include tax. Sales tax (GST/HST/PST) is calculated and added at checkout from your billing address.";

/** Features that require Plus. Everything not listed here is free. */
export const PLUS_FEATURES = [
  "unlimited_connections",
  "smart_inbox",
  "replan_learning",
  "forecasting",
  "household",
  "booking_links",
  "extended_conflict_window",
] as const;
export type PlusFeature = (typeof PLUS_FEATURES)[number];

/**
 * Features that must NEVER be gated behind Plus, even if a future plan
 * change is proposed. `canUseFeature` always allows these.
 */
export const NEVER_PAYWALLED = [
  "export",
  "delete_account",
  "delete_data",
  "disconnect",
  "privacy_controls",
  "support",
] as const;
export type NeverPaywalledFeature = (typeof NEVER_PAYWALLED)[number];

export type GatedFeature = PlusFeature | NeverPaywalledFeature;

export function canUseFeature(plan: PlanId, feature: GatedFeature): boolean {
  if ((NEVER_PAYWALLED as readonly string[]).includes(feature)) return true;
  return plan === "plus";
}

/** Free-plan limits. Plus is unlimited except the AI fair-use cap. */
export const FREE_LIMITS = {
  calendarConnections: 1,
  /** How far ahead Smart Scheduling looks for conflicts. */
  planningHorizonDays: 7,
} as const;

/** How far ahead Smart Scheduling looks on Plus. */
export const PLUS_PLANNING_HORIZON_DAYS = 14;

export function planningHorizonDays(plan: PlanId): number {
  return plan === "plus" ? PLUS_PLANNING_HORIZON_DAYS : FREE_LIMITS.planningHorizonDays;
}

/** What each Plus feature is called in an upgrade prompt. */
export const PLUS_FEATURE_LABEL: Record<PlusFeature, string> = {
  unlimited_connections: "Connecting more than one calendar",
  smart_inbox: "Smart Inbox",
  replan_learning: "Replanning that learns from your decisions",
  forecasting: "Deadline and capacity forecasting",
  household: "Household sharing",
  booking_links: "Creating booking links",
  extended_conflict_window: "Checking conflicts 14 days ahead",
};

const PLUS_REQUIRED_TAIL = "part of Chronos-V Plus";

/**
 * The one message every server-side Plus check throws, so the app can
 * recognise it and show an upgrade prompt instead of a generic error.
 */
export function plusRequiredMessage(feature: PlusFeature): string {
  return `${PLUS_FEATURE_LABEL[feature]} is ${PLUS_REQUIRED_TAIL}. See Pricing to upgrade. Export, delete and disconnect stay free.`;
}

export function isPlusRequiredMessage(message: unknown): boolean {
  return typeof message === "string" && message.includes(PLUS_REQUIRED_TAIL);
}

/**
 * AI fair-use caps (actions per UTC day). AI calls spend Lovable credits,
 * so both plans are capped; Plus gets a much higher ceiling. Export,
 * delete, and disconnect never count against these caps.
 */
export const AI_DAILY_CAPS: Record<PlanId, number> = {
  free: 30,
  plus: 500,
};

export function aiCapForPlan(plan: PlanId): number {
  return AI_DAILY_CAPS[plan];
}

export function aiUseAllowed(plan: PlanId, usedToday: number): boolean {
  return usedToday < aiCapForPlan(plan);
}

export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "incomplete"
  | "incomplete_expired"
  | "unpaid"
  | "paused"
  | "none";

/**
 * Map a Stripe subscription status to the effective plan.
 * `past_due` keeps Plus during Stripe's retry/grace window; access ends
 * when Stripe moves the subscription to canceled/unpaid/incomplete_expired.
 */
export function planForSubscriptionStatus(status: string | null | undefined): PlanId {
  return status === "active" || status === "trialing" || status === "past_due"
    ? "plus"
    : "free";
}

export type BillingState = {
  plan: PlanId;
  status: SubscriptionStatus;
  interval: BillingInterval | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /**
   * True when Plus is a free grant decided on the server (no Stripe
   * subscription, nothing billed). Never set from the browser.
   */
  complimentary: boolean;
  /** True when Stripe secrets are configured and checkout can open. */
  checkoutConfigured: boolean;
};

export const FREE_BILLING_STATE: BillingState = {
  plan: "free",
  status: "none",
  interval: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  complimentary: false,
  checkoutConfigured: false,
};

/** Human copy for the pricing page; kept here so web + docs stay in sync. */
export const FREE_FEATURE_LIST = [
  "1 connected calendar (Outlook or your phone's calendars), plus calendar file imports",
  "Daily plan, capture, and reminders",
  `Scheduling conflicts checked ${FREE_LIMITS.planningHorizonDays} days ahead`,
  `Up to ${AI_DAILY_CAPS.free} AI actions a day`,
  "Export, delete, and disconnect — always free",
] as const;

export const PLUS_FEATURE_LIST = [
  "Unlimited connected calendars",
  "Smart Inbox (appointment suggestions from your Outlook email)",
  "Replanning that learns from your decisions",
  "Deadline and capacity forecasting",
  "Household sharing",
  "Private availability booking links",
  `Scheduling conflicts checked ${PLUS_PLANNING_HORIZON_DAYS} days ahead`,
  `Up to ${AI_DAILY_CAPS.plus} AI actions a day`,
] as const;
