import { createHmac, timingSafeEqual } from "node:crypto";
import {
  FREE_BILLING_STATE,
  PLUS_PRICES,
  PLUS_PRODUCT_NAME,
  aiCapForPlan,
  planForSubscriptionStatus,
  type BillingInterval,
  type BillingState,
  type PlanId,
  type SubscriptionStatus,
} from "./billing";

/**
 * Chronos-V Plus — Stripe server helpers (Vocalis pattern).
 *
 * Stripe HTTP API directly, no SDK dependency. Secrets live in Lovable
 * by name only: STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET. When they
 * are absent every entry point fails gracefully (checkoutConfigured:
 * false / a plain-language error) and nothing is charged.
 *
 * Plan state is synced by the Stripe webhook into the
 * `chronos_subscriptions` table (service-role writes only; users can
 * read their own row). If that table is not migrated yet, reads degrade
 * to the free plan instead of erroring.
 */

const SITE_ORIGIN = "https://verolane.online";

export function stripeConfigured(): boolean {
  return Boolean(process.env["STRIPE_SECRET_KEY"]);
}

export function webhookConfigured(): boolean {
  return Boolean(process.env["STRIPE_WEBHOOK_SECRET"]);
}

function secretKey(): string {
  const key = process.env["STRIPE_SECRET_KEY"];
  if (!key) {
    throw new Error(
      "Plus checkout isn't open yet. Email jeff@verolane.ca and we'll let you know when it is.",
    );
  }
  return key;
}

async function stripePost<T>(path: string, params: Record<string, string>): Promise<T> {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params).toString(),
  });
  const result = (await response.json()) as T & { error?: { message?: string } };
  if (!response.ok) {
    console.error("Stripe API error", path, result.error?.message);
    throw new Error("Checkout couldn't open. Please try again in a moment.");
  }
  return result;
}

/** Inline price_data checkout params — no dashboard Product/Price needed. */
export function plusCheckoutParams(input: {
  userId: string;
  email?: string | null;
  customerId?: string | null;
  interval: BillingInterval;
  origin?: string;
}): Record<string, string> {
  const price = PLUS_PRICES[input.interval];
  const origin = input.origin ?? SITE_ORIGIN;
  const params: Record<string, string> = {
    mode: "subscription",
    // Stripe Tax (Jeff, 2026-12-18): prices are tax-exclusive, so GST/HST
    // and SK PST are calculated and added at checkout based on the
    // billing address Checkout collects.
    "automatic_tax[enabled]": "true",
    billing_address_collection: "required",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": price.currency,
    "line_items[0][price_data][unit_amount]": String(price.amountCents),
    "line_items[0][price_data][tax_behavior]": "exclusive",
    "line_items[0][price_data][recurring][interval]": input.interval,
    "line_items[0][price_data][product_data][name]": PLUS_PRODUCT_NAME,
    "line_items[0][price_data][product_data][description]":
      "Unlimited connections, Smart Inbox, replanning, forecasting, household sharing, and booking links for Chronos-V.",
    success_url: `${origin}/pricing?checkout=success`,
    cancel_url: `${origin}/pricing?checkout=cancelled`,
    client_reference_id: input.userId,
    "metadata[user_id]": input.userId,
    "metadata[app]": "chronos-v",
    "subscription_data[metadata][user_id]": input.userId,
    "subscription_data[metadata][app]": "chronos-v",
  };
  if (input.customerId) {
    params["customer"] = input.customerId;
    // Let Checkout save the collected billing address onto the existing
    // customer so automatic tax has a location to calculate from.
    params["customer_update[address]"] = "auto";
  } else if (input.email) params["customer_email"] = input.email;
  return params;
}

export async function createPlusCheckout(input: {
  userId: string;
  email?: string | null;
  interval: BillingInterval;
}): Promise<{ url: string }> {
  // A free grant must never be sent to a paid checkout.
  if (await hasComplimentaryPlus(input.userId)) {
    throw new Error(
      "Plus is already active on your account at no charge, so there is nothing to pay for.",
    );
  }
  const existing = await readSubscriptionRow(input.userId).catch(() => null);
  const session = await stripePost<{ url?: string }>(
    "checkout/sessions",
    plusCheckoutParams({ ...input, customerId: existing?.stripe_customer_id ?? null }),
  );
  if (!session.url) throw new Error("Checkout couldn't open. Please try again in a moment.");
  return { url: session.url };
}

export async function createBillingPortal(input: {
  userId: string;
}): Promise<{ url: string }> {
  const row = await readSubscriptionRow(input.userId).catch(() => null);
  if (!row?.stripe_customer_id) {
    throw new Error(
      "No billing account found yet. If you subscribed and can't manage it here, email jeff@verolane.ca.",
    );
  }
  const session = await stripePost<{ url?: string }>("billing_portal/sessions", {
    customer: row.stripe_customer_id,
    return_url: `${SITE_ORIGIN}/pricing`,
  });
  if (!session.url) throw new Error("Billing management couldn't open. Please try again.");
  return { url: session.url };
}

/* ------------------------------------------------------------------ */
/* Subscription state (chronos_subscriptions)                          */
/* ------------------------------------------------------------------ */

type SubscriptionRow = {
  user_id: string;
  plan: string;
  status: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  billing_interval: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
};

async function adminClient() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as never as {
    from: (table: string) => {
      select: (cols: string) => {
        eq: (col: string, val: string) => {
          maybeSingle: () => Promise<{ data: SubscriptionRow | null; error: unknown }>;
        };
      };
      upsert: (
        row: Record<string, unknown>,
        opts: { onConflict: string },
      ) => Promise<{ error: { message: string } | null }>;
    };
  };
}

async function readSubscriptionRow(userId: string): Promise<SubscriptionRow | null> {
  const admin = await adminClient();
  const { data, error } = await admin
    .from("chronos_subscriptions")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/* ------------------------------------------------------------------ */
/* Complimentary Plus (chronos_plus_grants)                            */
/* ------------------------------------------------------------------ */

/**
 * Free Plus is decided here, on the server, and nowhere else. The grant
 * list lives in `chronos_plus_grants` (service-role only: no browser role
 * can read or write it). A grant matches only the account's CONFIRMED
 * sign-in email, read from the auth record with the service role rather
 * than from anything the browser sends, so signing up with someone
 * else's address without access to its inbox grants nothing.
 */
export type GrantIdentity = { email: string | null; emailConfirmed: boolean };

export function normalizeGrantEmail(email: string | null | undefined): string | null {
  const value = (email ?? "").trim().toLowerCase();
  return value.length > 0 ? value : null;
}

export async function resolveComplimentaryPlus(
  userId: string,
  deps: {
    readIdentity: (userId: string) => Promise<GrantIdentity | null>;
    isGranted: (email: string) => Promise<boolean>;
  },
): Promise<boolean> {
  const identity = await deps.readIdentity(userId);
  if (!identity || !identity.emailConfirmed) return false;
  const email = normalizeGrantEmail(identity.email);
  if (!email) return false;
  return deps.isGranted(email);
}

/** Fail-closed: any error means no free grant. */
export async function hasComplimentaryPlus(userId: string): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return await resolveComplimentaryPlus(userId, {
      readIdentity: async (id) => {
        const { data, error } = await supabaseAdmin.auth.admin.getUserById(id);
        if (error || !data.user) return null;
        return {
          email: data.user.email ?? null,
          emailConfirmed: Boolean(data.user.email_confirmed_at),
        };
      },
      isGranted: async (email) => {
        const { data, error } = await supabaseAdmin
          .from("chronos_plus_grants")
          .select("email")
          .eq("email", email)
          .maybeSingle();
        if (error) throw new Error("Plus grant lookup failed");
        return Boolean(data);
      },
    });
  } catch (error) {
    console.error("Complimentary Plus check unavailable; not granting", error);
    return false;
  }
}

function complimentaryState(configured: boolean): BillingState {
  return {
    plan: "plus",
    status: "active",
    interval: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    complimentary: true,
    checkoutConfigured: configured,
  };
}

export async function getBillingState(
  userId: string,
  deps: {
    readRow?: (userId: string) => Promise<SubscriptionRow | null>;
    configured?: boolean;
    /** Free-grant check; defaults to the real server-side lookup. */
    hasGrant?: (userId: string) => Promise<boolean>;
  } = {},
): Promise<BillingState> {
  const configured = deps.configured ?? stripeConfigured();
  const hasGrant = async () => {
    try {
      return await (deps.hasGrant ?? hasComplimentaryPlus)(userId);
    } catch {
      return false;
    }
  };
  try {
    const row = await (deps.readRow ?? readSubscriptionRow)(userId);
    const status = ((row?.status || "none") as SubscriptionStatus);
    // A paid subscription is reported as paid; the free grant only fills in
    // when there is no active Stripe subscription.
    if (planForSubscriptionStatus(status) !== "plus" && (await hasGrant())) {
      return complimentaryState(configured);
    }
    if (!row) return { ...FREE_BILLING_STATE, checkoutConfigured: configured };
    return {
      plan: planForSubscriptionStatus(status),
      status,
      interval:
        row.billing_interval === "month" || row.billing_interval === "year"
          ? row.billing_interval
          : null,
      currentPeriodEnd: row.current_period_end,
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      complimentary: false,
      checkoutConfigured: configured,
    };
  } catch (error) {
    // Subscription table unavailable (or transient DB error): the free
    // grant is still honoured; otherwise degrade to free rather than
    // breaking the pricing page.
    console.error("Billing state unavailable, defaulting to free", error);
    if (await hasGrant()) return complimentaryState(configured);
    return { ...FREE_BILLING_STATE, checkoutConfigured: configured };
  }
}

export async function getPlanForUser(userId: string): Promise<PlanId> {
  return (await getBillingState(userId)).plan;
}

/* ------------------------------------------------------------------ */
/* AI fair-use caps                                                    */
/* ------------------------------------------------------------------ */

export type AiUseResult = {
  allowed: boolean;
  usedToday: number;
  cap: number;
  plan: PlanId;
  reason: "ok" | "cap_reached" | "unavailable";
};

/** Friendly, plain-language copy for a refused AI action. */
export function aiCapErrorMessage(result: AiUseResult): string {
  if (result.reason === "unavailable") {
    return "AI is paused for a moment while we check your daily limit. Please try again shortly \u2014 your plan and data are unaffected, and everything non-AI keeps working.";
  }
  if (result.plan === "plus") {
    return `You've used today's ${result.cap} Plus AI actions. They reset at midnight UTC; everything non-AI keeps working.`;
  }
  return `You've used today's ${result.cap} free AI actions. They reset at midnight UTC \u2014 Plus raises the limit to 500 a day (see Pricing), and everything non-AI keeps working.`;
}

/** Thrown by assertAiUseAllowed; Smart Inbox uses it to stop a scan cleanly. */
export class AiUseLimitError extends Error {
  readonly result: AiUseResult;
  constructor(result: AiUseResult) {
    super(aiCapErrorMessage(result));
    this.name = "AiUseLimitError";
    this.result = result;
  }
}

export type RecordAiUseDeps = {
  getPlan?: (userId: string) => Promise<PlanId>;
  rpc?: (
    userId: string,
    kind: string,
    day: string,
  ) => Promise<{ data: number | null; error: { message: string } | null }>;
};

/**
 * Record one AI action and report whether it is within the plan cap.
 * Call this BEFORE spending Lovable AI credits. Fail-closed: if the
 * usage table/RPC is unavailable (e.g. billing migration not applied
 * yet) the action is refused rather than spending credits uncapped.
 * Plan reads still degrade to Free (getBillingState), so a missing
 * billing migration means the Free cap applies once usage recording
 * works, and no AI spend happens until it does.
 * Export/delete/disconnect must never call this.
 */
export async function recordAiUse(
  userId: string,
  kind: string,
  deps: RecordAiUseDeps = {},
): Promise<AiUseResult> {
  const plan = await (deps.getPlan ?? getPlanForUser)(userId);
  const cap = aiCapForPlan(plan);
  const today = new Date().toISOString().slice(0, 10);
  try {
    const rpc =
      deps.rpc ??
      (async (uid: string, k: string, day: string) => {
        const admin = (await adminClient()) as never as {
          rpc: (
            fn: string,
            args: Record<string, unknown>,
          ) => Promise<{ data: number | null; error: { message: string } | null }>;
        };
        return admin.rpc("chronos_record_ai_use", {
          p_user_id: uid,
          p_kind: k,
          p_day: day,
        });
      });
    const { data, error } = await rpc(userId, kind.slice(0, 64), today);
    if (error) throw error;
    if (typeof data !== "number" || !Number.isFinite(data)) {
      throw new Error("AI usage recording returned no count");
    }
    const usedToday = data;
    const allowed = usedToday <= cap;
    return {
      allowed,
      usedToday,
      cap,
      plan,
      reason: allowed ? "ok" : "cap_reached",
    };
  } catch (error) {
    console.error("AI usage recording unavailable; refusing AI action (fail-closed)", error);
    return { allowed: false, usedToday: 0, cap, plan, reason: "unavailable" };
  }
}

/**
 * Gate one AI call site: records the action and throws a friendly
 * AiUseLimitError when the daily cap is reached or usage recording is
 * unavailable. Call immediately before the AI request, after cheaper
 * validation, so refused/unconfigured calls don't burn the cap.
 */
export async function assertAiUseAllowed(
  userId: string,
  kind: string,
  deps: RecordAiUseDeps = {},
): Promise<AiUseResult> {
  const result = await recordAiUse(userId, kind, deps);
  if (!result.allowed) throw new AiUseLimitError(result);
  return result;
}

/* ------------------------------------------------------------------ */
/* Webhook                                                             */
/* ------------------------------------------------------------------ */

/** Verify a Stripe webhook signature (t=...,v1=... HMAC-SHA256). */
export function verifyStripeSignature(
  payload: string,
  signatureHeader: string | null,
  secret: string,
  toleranceSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!signatureHeader || !secret) return false;
  const parts = new Map<string, string[]>();
  for (const piece of signatureHeader.split(",")) {
    const [key, value] = piece.split("=", 2);
    if (!key || !value) continue;
    const list = parts.get(key.trim()) ?? [];
    list.push(value.trim());
    parts.set(key.trim(), list);
  }
  const timestamp = Number(parts.get("t")?.[0]);
  const signatures = parts.get("v1") ?? [];
  if (!Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  return signatures.some((signature) => {
    const candidate = Buffer.from(signature, "utf8");
    return candidate.length === expectedBuf.length && timingSafeEqual(candidate, expectedBuf);
  });
}

export function verifyStripeWebhook(payload: string, signatureHeader: string | null): boolean {
  const secret = process.env["STRIPE_WEBHOOK_SECRET"];
  if (!secret) return false;
  return verifyStripeSignature(payload, signatureHeader, secret);
}

type StripeSubscriptionLike = {
  id?: string;
  customer?: string;
  status?: string;
  cancel_at_period_end?: boolean;
  current_period_end?: number;
  metadata?: Record<string, string>;
  items?: {
    data?: Array<{
      current_period_end?: number;
      price?: { recurring?: { interval?: string } };
    }>;
  };
};

type StripeEvent = {
  type?: string;
  data?: {
    object?: StripeSubscriptionLike & {
      client_reference_id?: string;
      subscription?: string;
      payment_status?: string;
    };
  };
};

async function upsertSubscription(input: {
  userId: string;
  status: string;
  customerId?: string | null;
  subscriptionId?: string | null;
  interval?: string | null;
  currentPeriodEnd?: number | null;
  cancelAtPeriodEnd?: boolean;
}): Promise<void> {
  const admin = await adminClient();
  // Merge with the existing row so partial events (checkout completed,
  // invoice.payment_failed) don't wipe interval / period details that a
  // subscription event already recorded.
  const existing = await readSubscriptionRow(input.userId).catch(() => null);
  const { error } = await admin.from("chronos_subscriptions").upsert(
    {
      user_id: input.userId,
      plan: planForSubscriptionStatus(input.status),
      status: input.status,
      stripe_customer_id: input.customerId ?? existing?.stripe_customer_id ?? null,
      stripe_subscription_id:
        input.subscriptionId ?? existing?.stripe_subscription_id ?? null,
      billing_interval:
        input.interval === "month" || input.interval === "year"
          ? input.interval
          : (existing?.billing_interval ?? null),
      current_period_end: input.currentPeriodEnd
        ? new Date(input.currentPeriodEnd * 1000).toISOString()
        : (existing?.current_period_end ?? null),
      cancel_at_period_end:
        input.cancelAtPeriodEnd ?? existing?.cancel_at_period_end ?? false,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) throw new Error(`Subscription sync failed: ${error.message}`);
}

async function userIdForCustomer(customerId: string): Promise<string | null> {
  try {
    const admin = (await adminClient()) as never as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (col: string, val: string) => {
            maybeSingle: () => Promise<{
              data: { user_id: string } | null;
              error: unknown;
            }>;
          };
        };
      };
    };
    const { data } = await admin
      .from("chronos_subscriptions")
      .select("user_id")
      .eq("stripe_customer_id", customerId)
      .maybeSingle();
    return data?.user_id ?? null;
  } catch {
    return null;
  }
}

/**
 * Apply one verified Stripe event to plan state. Returns a short
 * outcome string for logging. Throws on sync failure so the webhook
 * route returns 500 and Stripe retries.
 */
export async function applyStripeEvent(event: StripeEvent): Promise<string> {
  const object = event.data?.object ?? {};
  switch (event.type) {
    case "checkout.session.completed": {
      const userId = object.metadata?.["user_id"] ?? object.client_reference_id;
      if (!userId) return "checkout.session.completed: no user_id, ignored";
      if (object.payment_status && object.payment_status !== "paid" && object.payment_status !== "no_payment_required") {
        return "checkout.session.completed: unpaid, ignored";
      }
      await upsertSubscription({
        userId,
        status: "active",
        customerId: typeof object.customer === "string" ? object.customer : null,
        subscriptionId: typeof object.subscription === "string" ? object.subscription : null,
      });
      return "checkout.session.completed: plus active";
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const customerId = typeof object.customer === "string" ? object.customer : null;
      const userId =
        object.metadata?.["user_id"] ??
        (customerId ? await userIdForCustomer(customerId) : null);
      if (!userId) return `${event.type}: no user_id, ignored`;
      const item = object.items?.data?.[0];
      const status =
        event.type === "customer.subscription.deleted"
          ? "canceled"
          : (object.status ?? "none");
      await upsertSubscription({
        userId,
        status,
        customerId,
        subscriptionId: object.id ?? null,
        interval: item?.price?.recurring?.interval ?? null,
        currentPeriodEnd: item?.current_period_end ?? object.current_period_end ?? null,
        cancelAtPeriodEnd: object.cancel_at_period_end,
      });
      return `${event.type}: plan=${planForSubscriptionStatus(status)}`;
    }
    case "invoice.payment_failed": {
      const customerId = typeof object.customer === "string" ? object.customer : null;
      const userId = customerId ? await userIdForCustomer(customerId) : null;
      if (!userId) return "invoice.payment_failed: unknown customer, ignored";
      // Keep Plus during Stripe's retry window; subscription.updated /
      // deleted events make the final call.
      await upsertSubscription({
        userId,
        status: "past_due",
        customerId,
        subscriptionId:
          typeof object.subscription === "string" ? object.subscription : null,
      });
      return "invoice.payment_failed: past_due (grace)";
    }
    default:
      return `${event.type ?? "unknown"}: ignored`;
  }
}
