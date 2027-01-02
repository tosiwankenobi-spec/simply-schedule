/**
 * Release block A server functions: web push subscriptions, task splitting,
 * and private booking links. Authenticated functions run as the user (RLS);
 * the two public booking functions use the service role but only ever expose
 * free times for a valid, enabled, unexpired token.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  generateBookingSlots,
  isBookingSlug,
  isPlausibleBookingToken,
  normalizeBookingConfig,
  slotIsFree,
  type BookingLinkConfig,
  type BusyInterval,
} from "./booking-links";
import { validateSplitParts } from "./task-splitting";
import { bookingDisplayStatus, canMarkNoShow, type BookingDisplayStatus } from "./booking-reminders";
import { formatWhenInZone, isValidTimeZone } from "./booking-time";
import {
  enabledTemplates,
  normalizeTradesSettings,
  tradesSlotConfig,
  validateServiceCallGuest,
  TRADES_SLOT_STEP_MIN,
  type PublicTradesPage,
  type TradesSettings,
} from "./trades";

// New tables are not in the generated Database types yet; access them through
// a narrow untyped view instead of weakening types everywhere else.
type UntypedTable = {
  select: (cols: string) => UntypedQuery;
  insert: (row: Record<string, unknown>) => UntypedQuery;
  upsert: (row: Record<string, unknown>, opts?: Record<string, unknown>) => UntypedQuery;
  update: (row: Record<string, unknown>) => UntypedQuery;
  delete: () => UntypedQuery;
};
type UntypedQuery = PromiseLike<{ data: unknown; error: { message: string } | null }> & {
  eq: (col: string, val: unknown) => UntypedQuery;
  neq: (col: string, val: unknown) => UntypedQuery;
  in: (col: string, val: unknown[]) => UntypedQuery;
  or: (filter: string) => UntypedQuery;
  gte: (col: string, val: unknown) => UntypedQuery;
  lte: (col: string, val: unknown) => UntypedQuery;
  order: (col: string, opts?: Record<string, unknown>) => UntypedQuery;
  limit: (n: number) => UntypedQuery;
  select: (cols: string) => UntypedQuery;
  maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
  single: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
};
function table(client: unknown, name: string): UntypedTable {
  return (client as { from: (n: string) => UntypedTable }).from(name);
}
async function rows(query: UntypedQuery): Promise<Record<string, unknown>[]> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data as Record<string, unknown>[] | null) ?? [];
}

/* ---------------- Web push ---------------- */

export const getWebPushSetup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getVapidPublicKey } = await import("./web-push.server");
    const [vapidPublicKey, subscriptions] = await Promise.all([
      getVapidPublicKey(),
      rows(
        table(context.supabase, "push_subscriptions")
          .select("id,endpoint,user_agent,created_at,last_seen_at")
          .eq("user_id", context.userId)
          .order("created_at", { ascending: false }),
      ),
    ]);
    return {
      vapidPublicKey,
      devices: subscriptions.map((s) => ({
        id: String(s["id"]),
        endpoint: String(s["endpoint"]),
        userAgent: (s["user_agent"] as string | null) ?? null,
        createdAt: String(s["created_at"]),
      })),
    };
  });

const subscribeSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({
    p256dh: z.string().min(20).max(500),
    auth: z.string().min(10).max(200),
  }),
  userAgent: z.string().max(300).optional(),
});

export const savePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => subscribeSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { error } = await table(context.supabase, "push_subscriptions").upsert(
      {
        user_id: context.userId,
        endpoint: data.endpoint,
        p256dh: data.keys.p256dh,
        auth: data.keys.auth,
        user_agent: data.userAgent ?? null,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const removePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ endpoint: z.string().max(2000) }).parse(i))
  .handler(async ({ data, context }) => {
    const { error } = await table(context.supabase, "push_subscriptions")
      .delete()
      .eq("user_id", context.userId)
      .eq("endpoint", data.endpoint);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const sendTestWebPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { sendWebPushToUser } = await import("./web-push.server");
    const result = await sendWebPushToUser(context.userId, {
      title: "Chronos-V test push",
      body: "Web push is working — reminders can reach this device with the app closed.",
      url: "/setup/notifications",
    });
    if (result.sent === 0) {
      throw new Error(
        "No subscribed device accepted the test push. Enable push on this device first.",
      );
    }
    return result;
  });

/* ---------------- Task splitting ---------------- */

const splitSchema = z.object({
  taskId: z.string().uuid(),
  parts: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        estimated_min: z.number().int().min(5).max(480),
        phase: z.string().max(60).default("Part"),
      }),
    )
    .min(2)
    .max(12),
});

export const applyTaskSplit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => splitSchema.parse(i))
  .handler(async ({ data, context }) => {
    const parts = validateSplitParts(data.parts);
    const { data: original, error: readError } = await context.supabase
      .from("tasks")
      .select("id,title,notes,priority,energy,deadline,status")
      .eq("id", data.taskId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (readError) throw readError;
    if (!original) throw new Error("That task no longer exists.");
    if (original.status === "done") throw new Error("That task is already done.");

    const inserts = parts.map((part, index) => ({
      user_id: context.userId,
      title: part.title,
      notes: `Part ${index + 1} of ${parts.length} — split from "${original.title}".`,
      estimated_min: part.estimated_min,
      priority: original.priority,
      energy: original.energy,
      deadline: original.deadline,
      status: "open",
    }));
    const { error: insertError } = await context.supabase.from("tasks").insert(inserts);
    if (insertError) throw insertError;

    const { error: closeError } = await context.supabase
      .from("tasks")
      .update({
        status: "done",
        notes: `${original.notes ? `${original.notes}\n` : ""}Split into ${parts.length} parts on ${new Date().toISOString().slice(0, 10)}.`,
      })
      .eq("id", data.taskId)
      .eq("user_id", context.userId);
    if (closeError) throw closeError;
    return { ok: true, created: parts.length };
  });

/* ---------------- Booking links (owner) ---------------- */

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const bookingCreateSchema = z.object({
  title: z.string().min(1).max(120),
  durationMin: z.number().int().min(10).max(240).default(30),
  bufferMin: z.number().int().min(0).max(120).default(10),
  daysAhead: z.number().int().min(1).max(60).default(14),
  workStartMin: z.number().int().min(0).max(1439).default(540),
  workEndMin: z.number().int().min(1).max(1440).default(1020),
  tzOffsetMin: z.number().int().min(-900).max(900).default(0),
  expiresInDays: z.number().int().min(1).max(365).default(90),
  /** A service-call link (Chronos-V for Trades): services, branding and policy come from the Trades settings. */
  trades: z.boolean().default(false),
});

export type BookingLinkSummary = {
  id: string;
  title: string;
  durationMin: number;
  enabled: boolean;
  expiresAt: string | null;
  createdAt: string;
  bookings: number;
  trades: boolean;
};

export const listBookingLinks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BookingLinkSummary[]> => {
    const links = await rows(
      table(context.supabase, "booking_links")
        .select("id,title,duration_min,enabled,expires_at,created_at,trades")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false }),
    );
    const bookings = await rows(
      table(context.supabase, "bookings").select("id,link_id").eq("user_id", context.userId),
    );
    const counts = new Map<string, number>();
    for (const b of bookings) counts.set(String(b["link_id"]), (counts.get(String(b["link_id"])) ?? 0) + 1);
    return links.map((link) => ({
      id: String(link["id"]),
      title: String(link["title"]),
      durationMin: Number(link["duration_min"]),
      enabled: Boolean(link["enabled"]),
      expiresAt: (link["expires_at"] as string | null) ?? null,
      createdAt: String(link["created_at"]),
      bookings: counts.get(String(link["id"])) ?? 0,
      trades: link["trades"] === true,
    }));
  });

/** The raw token is returned once, here — only its hash is stored. */
export const createBookingLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => bookingCreateSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { requirePlus } = await import("./plus-gate.server");
    await requirePlus(context.userId, "booking_links");
    const config = normalizeBookingConfig(data);
    const token = newToken();
    const { data: created, error } = await table(context.supabase, "booking_links")
      .insert({
        user_id: context.userId,
        token_hash: await hashToken(token),
        title: data.title.trim(),
        duration_min: config.durationMin,
        buffer_min: config.bufferMin,
        days_ahead: config.daysAhead,
        work_start_min: config.workStartMin,
        work_end_min: config.workEndMin,
        tz_offset_min: config.tzOffsetMin,
        trades: data.trades,
        enabled: true,
        expires_at: new Date(Date.now() + data.expiresInDays * 86400000).toISOString(),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: String(created?.["id"]), token, path: `/book/${token}` };
  });

export const setBookingLinkEnabled = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ id: z.string().uuid(), enabled: z.boolean() }).parse(i),
  )
  .handler(async ({ data, context }) => {
    // Switching a link off is always allowed; switching one on needs Plus.
    if (data.enabled) {
      const { requirePlus } = await import("./plus-gate.server");
      await requirePlus(context.userId, "booking_links");
    }
    const { error } = await table(context.supabase, "booking_links")
      .update({ enabled: data.enabled })
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteBookingLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { error } = await table(context.supabase, "booking_links")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ---------------- Booking links (public) ---------------- */

type LinkRow = {
  id: string;
  user_id: string;
  title: string;
  config: BookingLinkConfig;
  trades: boolean;
};

async function loadTradesSettings(userId: string): Promise<TradesSettings> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await table(supabaseAdmin, "trades_settings")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  return normalizeTradesSettings(data);
}

async function loadPublicLink(token: string): Promise<LinkRow | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const linkColumns =
    "id,user_id,title,duration_min,buffer_min,days_ahead,work_start_min,work_end_min,tz_offset_min,enabled,expires_at,trades";
  let data: Record<string, unknown> | null = null;
  let tokenHash: string | null = null;
  if (isBookingSlug(token)) {
    // A short address (for example /book/jeff). Only the server can assign
    // one, in the service-role-only booking_link_slugs table.
    const { data: slugRow } = await table(supabaseAdmin, "booking_link_slugs")
      .select("link_id")
      .eq("slug", token.toLowerCase())
      .maybeSingle();
    if (!slugRow?.["link_id"]) return null;
    ({ data } = await table(supabaseAdmin, "booking_links")
      .select(linkColumns)
      .eq("id", slugRow["link_id"])
      .maybeSingle());
  } else {
    if (!isPlausibleBookingToken(token)) return null;
    tokenHash = await hashToken(token);
    ({ data } = await table(supabaseAdmin, "booking_links")
      .select(linkColumns)
      .eq("token_hash", tokenHash)
      .maybeSingle());
  }
  if (!data && tokenHash) {
    // A rebooking link from a no-show follow-up email: it opens the same
    // booking link, and only while that link is still on and unexpired.
    const { data: missed } = await table(supabaseAdmin, "bookings")
      .select("link_id")
      .eq("rebook_token_hash", tokenHash)
      .maybeSingle();
    if (missed?.["link_id"]) {
      ({ data } = await table(supabaseAdmin, "booking_links")
        .select(linkColumns)
        .eq("id", missed["link_id"])
        .maybeSingle());
    }
  }
  if (!data || !data["enabled"]) return null;
  if (data["expires_at"] && Date.parse(String(data["expires_at"])) < Date.now()) return null;
  // Booking links are a Plus feature: a link whose owner is no longer on Plus
  // stops taking bookings (it is not deleted, and works again on Plus).
  const { hasPlus } = await import("./plus-gate.server");
  if (!(await hasPlus(String(data["user_id"])))) return null;
  return {
    id: String(data["id"]),
    user_id: String(data["user_id"]),
    title: String(data["title"]),
    trades: data["trades"] === true,
    config: normalizeBookingConfig({
      durationMin: Number(data["duration_min"]),
      bufferMin: Number(data["buffer_min"]),
      daysAhead: Number(data["days_ahead"]),
      workStartMin: Number(data["work_start_min"]),
      workEndMin: Number(data["work_end_min"]),
      tzOffsetMin: Number(data["tz_offset_min"]),
    }),
  };
}

async function busyIntervals(userId: string, config: BookingLinkConfig): Promise<BusyInterval[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const now = Date.now();
  const horizon = new Date(now + (config.daysAhead + 1) * 86400000).toISOString();
  const appointments = await rows(
    table(supabaseAdmin, "appointments")
      .select("starts_at,ends_at")
      .eq("user_id", userId)
      // All-day markers (holidays, birthdays) belong to a date, not to clock
      // hours, so they never block a bookable time.
      .eq("is_all_day", false)
      .gte("starts_at", new Date(now - 86400000).toISOString())
      .lte("starts_at", horizon),
  );
  return appointments
    .map((a) => {
      const startsAtMs = Date.parse(String(a["starts_at"]));
      const endsAtMs = a["ends_at"]
        ? Date.parse(String(a["ends_at"]))
        : startsAtMs + 60 * 60000;
      return { startsAtMs, endsAtMs };
    })
    .filter((b) => Number.isFinite(b.startsAtMs) && b.endsAtMs > b.startsAtMs);
}

export const getPublicBookingPage = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) => z.object({ token: z.string().max(200) }).parse(i))
  .handler(async ({ data }) => {
    const link = await loadPublicLink(data.token);
    if (!link) return { found: false as const };
    if (link.trades) {
      // A service-call page: one set of free times per service, each using
      // that service's length and the owner's travel buffer.
      const settings = await loadTradesSettings(link.user_id);
      const busy = await busyIntervals(link.user_id, link.config);
      const now = Date.now();
      const trades: PublicTradesPage = {
        businessName: settings.businessName,
        logoUrl: settings.logoUrl,
        phone: settings.phone,
        intro: settings.intro,
        serviceArea: settings.serviceArea,
        radiusKm: settings.radiusKm,
        communities: settings.communities,
        policyText: settings.policyText,
        travelBufferMin: settings.travelBufferMin,
        emailReminders: settings.emailDayBefore || settings.emailMorningOf,
        services: enabledTemplates(settings).map((template) => ({
          id: template.id,
          name: template.name,
          durationMin: template.durationMin,
          slots: generateBookingSlots(
            tradesSlotConfig(link.config, template, settings.travelBufferMin),
            busy,
            now,
            120,
            TRADES_SLOT_STEP_MIN,
          ).slice(0, 200),
        })),
      };
      return { found: true as const, title: link.title, durationMin: 0, slots: [], trades };
    }
    const slots = generateBookingSlots(
      link.config,
      await busyIntervals(link.user_id, link.config),
      Date.now(),
    );
    return {
      found: true as const,
      title: link.title,
      durationMin: link.config.durationMin,
      slots: slots.slice(0, 200),
      trades: null,
    };
  });

const bookSchema = z.object({
  token: z.string().max(200),
  startsAt: z.string().datetime(),
  guestName: z.string().min(1).max(120),
  guestEmail: z.string().email().max(200),
  note: z.string().max(500).optional(),
  /** The time zone the guest was shown times in (IANA name). */
  guestTimezone: z.string().max(100).optional(),
  /** Service-call links only. */
  serviceId: z.string().max(40).optional(),
  guestPhone: z.string().max(30).optional(),
  serviceAddress: z.string().max(300).optional(),
});

export const bookPublicSlot = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) => bookSchema.parse(i))
  .handler(async ({ data }) => {
    const link = await loadPublicLink(data.token);
    if (!link) throw new Error("This booking link is no longer available.");
    const startsAtMs = Date.parse(data.startsAt);
    if (!Number.isFinite(startsAtMs) || startsAtMs < Date.now() + 60 * 60000) {
      throw new Error("Pick a time at least an hour from now.");
    }
    // A service call uses the chosen service's length and the travel buffer.
    let tradesSettings: TradesSettings | null = null;
    let service: { name: string; durationMin: number } | null = null;
    if (link.trades) {
      const problem = validateServiceCallGuest(data);
      if (problem) throw new Error(problem);
      tradesSettings = await loadTradesSettings(link.user_id);
      const template = enabledTemplates(tradesSettings).find((t) => t.id === data.serviceId);
      if (!template) throw new Error("That service is no longer offered. Pick another.");
      service = { name: template.name, durationMin: template.durationMin };
      link.config = tradesSlotConfig(link.config, template, tradesSettings.travelBufferMin);
    }
    // The slot must be one we would offer right now — no invented times.
    const offered = generateBookingSlots(
      link.config,
      await busyIntervals(link.user_id, link.config),
      Date.now(),
      120,
      link.trades ? TRADES_SLOT_STEP_MIN : undefined,
    );
    if (!offered.some((slot) => Date.parse(slot.startsAt) === startsAtMs)) {
      throw new Error("That time was just taken or is no longer offered. Pick another.");
    }
    if (!slotIsFree(link.config, await busyIntervals(link.user_id, link.config), startsAtMs)) {
      throw new Error("That time was just taken. Pick another.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Simple abuse brake: at most 20 bookings per link per day.
    const recent = await rows(
      table(supabaseAdmin, "bookings")
        .select("id")
        .eq("link_id", link.id)
        .gte("created_at", new Date(Date.now() - 86400000).toISOString()),
    );
    if (recent.length >= 20) throw new Error("This link has reached its daily booking limit.");

    const endsAt = new Date(startsAtMs + link.config.durationMin * 60000).toISOString();
    const { data: appointment, error: apptError } = await table(supabaseAdmin, "appointments")
      .insert({
        user_id: link.user_id,
        title: `${service?.name ?? link.title} — ${data.guestName.trim()}`,
        notes: `Booked via private link by ${data.guestName.trim()} <${data.guestEmail.trim()}>.${
          service ? `\nPhone: ${(data.guestPhone ?? "").trim()}` : ""
        }${data.note?.trim() ? `\n${data.note.trim()}` : ""}`,
        ...(service ? { location: (data.serviceAddress ?? "").trim() } : {}),
        starts_at: new Date(startsAtMs).toISOString(),
        ends_at: endsAt,
        source: "booking-link",
      })
      .select("id")
      .single();
    if (apptError) throw new Error(apptError.message);

    const guestTimezone = isValidTimeZone(data.guestTimezone) ? data.guestTimezone : null;
    const { data: booking, error: bookingError } = await table(supabaseAdmin, "bookings")
      .insert({
      link_id: link.id,
      user_id: link.user_id,
      appointment_id: appointment?.["id"] ?? null,
      guest_name: data.guestName.trim(),
      guest_email: data.guestEmail.trim(),
      guest_timezone: guestTimezone,
      starts_at: new Date(startsAtMs).toISOString(),
      ends_at: endsAt,
      ...(service
        ? {
            guest_phone: (data.guestPhone ?? "").trim(),
            service_address: (data.serviceAddress ?? "").trim(),
            service_name: service.name,
            service_duration_min: service.durationMin,
          }
        : {}),
      })
      .select("id")
      .single();
    if (bookingError) {
      // Unique (link_id, starts_at) lost a race — remove the appointment.
      if (appointment?.["id"]) {
        await table(supabaseAdmin, "appointments").delete().eq("id", appointment["id"]);
      }
      throw new Error("That time was just taken. Pick another.");
    }

    // Confirmation email to the guest, from the app's own sender. The booking
    // stands even when the email cannot be sent; the outcome is recorded.
    const bookingId = booking?.["id"] ? String(booking["id"]) : null;
    let confirmationEmail: "sent" | "suppressed" | "failed" | "off" = "failed";
    if (bookingId && tradesSettings && !tradesSettings.emailConfirmation) {
      // The business turned confirmation emails off: none is sent.
      confirmationEmail = "off";
      await table(supabaseAdmin, "bookings")
        .update({ confirmation_email_state: "off", confirmation_email_at: new Date().toISOString() })
        .eq("id", bookingId);
    } else if (bookingId) {
      try {
        const { sendTemplateEmail } = await import("./email-templates/send-email");
        const zone = guestTimezone;
        const result = await sendTemplateEmail("booking-confirmation", data.guestEmail.trim(), {
          templateData: {
            guestName: data.guestName.trim(),
            bookingTitle: service?.name ?? link.title,
            whenLabel: formatWhenInZone(new Date(startsAtMs).toISOString(), zone),
            durationMin: link.config.durationMin,
            ...(tradesSettings
              ? {
                  businessName: tradesSettings.businessName,
                  serviceAddress: (data.serviceAddress ?? "").trim(),
                  policyText: tradesSettings.policyText,
                }
              : {}),
          },
          idempotencyKey: `booking-confirmation-${bookingId}`,
        });
        confirmationEmail = result.sent ? "sent" : "suppressed";
      } catch (error) {
        console.error("Booking confirmation email failed", error);
        confirmationEmail = "failed";
      }
      await table(supabaseAdmin, "bookings")
        .update({
          confirmation_email_state: confirmationEmail,
          confirmation_email_at: new Date().toISOString(),
        })
        .eq("id", bookingId);
    }

    // Tell the owner, best-effort.
    try {
      const { sendWebPushToUser } = await import("./web-push.server");
      await sendWebPushToUser(link.user_id, {
        title: `New booking: ${service?.name ?? link.title}`,
        body: `${data.guestName.trim()} booked ${new Date(startsAtMs).toLocaleString()}.`,
        url: "/today",
      });
    } catch {
      /* push is optional */
    }
    return {
      ok: true,
      startsAt: new Date(startsAtMs).toISOString(),
      endsAt,
      title: service?.name ?? link.title,
      durationMin: link.config.durationMin,
      confirmationEmailSent: confirmationEmail === "sent",
      confirmationEmailOff: confirmationEmail === "off",
    };
  });


/* ---------------- Bookings (owner): list + no-show follow-up ---------------- */

const PUBLIC_SITE_URL = "https://verolane.online";

export type HostBooking = {
  id: string;
  linkTitle: string;
  guestName: string;
  guestEmail: string;
  guestTimezone: string | null;
  startsAt: string;
  endsAt: string;
  status: BookingDisplayStatus;
  /** Whether "Mark as no-show" is offered, and why not when it is not. */
  canMarkNoShow: boolean;
  noShowBlockedReason: string | null;
  /** sent | suppressed | failed | no_link | sending | null */
  noShowEmailState: string | null;
  reminder24hSentAt: string | null;
  reminder1hSentAt: string | null;
};

const NO_SHOW_REASON: Record<string, string> = {
  cancelled: "This booking was cancelled.",
  already: "Already marked as a no-show.",
  "not-started": "You can mark a no-show once the start time has passed.",
  "too-old": "This booking is more than two weeks old.",
};

/** Deterministic, unguessable rebooking token: only its hash is stored. */
async function rebookTokenFor(bookingId: string): Promise<string> {
  const secret =
    process.env["PLAN_PREVIEW_SIGNING_SECRET"] ?? process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!secret) throw new Error("Rebooking links are not configured.");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`chronos-rebook:${bookingId}`),
  );
  let binary = "";
  for (const byte of new Uint8Array(signature)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const listHostBookings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<HostBooking[]> => {
    const nowMs = Date.now();
    const bookings = await rows(
      table(context.supabase, "bookings")
        .select(
          "id,link_id,appointment_id,guest_name,guest_email,guest_timezone,starts_at,ends_at,status,no_show_email_state,reminder_24h_sent_at,reminder_1h_sent_at",
        )
        .eq("user_id", context.userId)
        .gte("starts_at", new Date(nowMs - 30 * 86400000).toISOString())
        .order("starts_at", { ascending: false })
        .limit(50),
    );
    if (bookings.length === 0) return [];
    const links = await rows(
      table(context.supabase, "booking_links").select("id,title").eq("user_id", context.userId),
    );
    const titles = new Map(links.map((l) => [String(l["id"]), String(l["title"])]));

    // A booking whose schedule entry the host removed is cancelled.
    const appointmentIds = bookings
      .filter((b) => b["status"] === "confirmed" && b["appointment_id"])
      .map((b) => String(b["appointment_id"]));
    const alive = new Set<string>();
    if (appointmentIds.length > 0) {
      const found = await rows(
        table(context.supabase, "appointments")
          .select("id")
          .eq("user_id", context.userId)
          .in("id", appointmentIds),
      );
      for (const a of found) alive.add(String(a["id"]));
    }
    const removed = bookings.filter(
      (b) => b["status"] === "confirmed" && b["appointment_id"] && !alive.has(String(b["appointment_id"])),
    );
    if (removed.length > 0) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await table(supabaseAdmin, "bookings")
        .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
        .eq("user_id", context.userId)
        .eq("status", "confirmed")
        .in("id", removed.map((b) => String(b["id"])));
      for (const b of removed) b["status"] = "cancelled";
    }

    return bookings.map((b) => {
      const startsAtMs = Date.parse(String(b["starts_at"]));
      const endsAtMs = Date.parse(String(b["ends_at"]));
      const status = String(b["status"]);
      const decision = canMarkNoShow({ status, startsAtMs, nowMs });
      return {
        id: String(b["id"]),
        linkTitle: titles.get(String(b["link_id"])) ?? "Booking",
        guestName: String(b["guest_name"] ?? ""),
        guestEmail: String(b["guest_email"] ?? ""),
        guestTimezone: (b["guest_timezone"] as string | null) ?? null,
        startsAt: String(b["starts_at"]),
        endsAt: String(b["ends_at"]),
        status: bookingDisplayStatus({ status, startsAtMs, endsAtMs, nowMs }),
        canMarkNoShow: decision.ok,
        noShowBlockedReason: decision.ok ? null : (NO_SHOW_REASON[decision.reason] ?? null),
        noShowEmailState: (b["no_show_email_state"] as string | null) ?? null,
        reminder24hSentAt: (b["reminder_24h_sent_at"] as string | null) ?? null,
        reminder1hSentAt: (b["reminder_1h_sent_at"] as string | null) ?? null,
      };
    });
  });

export type NoShowResult = {
  ok: true;
  /** sent | suppressed | failed | no_link | already_sent */
  email: "sent" | "suppressed" | "failed" | "no_link" | "already_sent";
  message: string;
};

/**
 * Marks a booking as a no-show and emails the guest a polite follow-up with
 * a rebooking link — once. Calling it again only retries an email that
 * failed; a follow-up that already went out is never sent twice.
 */
export const markBookingNoShow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }): Promise<NoShowResult> => {
    const { data: booking } = await table(context.supabase, "bookings")
      .select(
        "id,link_id,appointment_id,guest_name,guest_email,guest_timezone,starts_at,status,no_show_email_state",
      )
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!booking) throw new Error("That booking could not be found.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let status = String(booking["status"]);

    if (status === "confirmed") {
      if (booking["appointment_id"]) {
        const { data: appointment } = await table(context.supabase, "appointments")
          .select("id")
          .eq("id", booking["appointment_id"])
          .maybeSingle();
        if (!appointment) {
          await table(supabaseAdmin, "bookings")
            .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
            .eq("id", data.id)
            .eq("user_id", context.userId)
            .eq("status", "confirmed");
          throw new Error(NO_SHOW_REASON["cancelled"]);
        }
      }
      const decision = canMarkNoShow({
        status,
        startsAtMs: Date.parse(String(booking["starts_at"])),
        nowMs: Date.now(),
      });
      if (!decision.ok) throw new Error(NO_SHOW_REASON[decision.reason] ?? "Not available.");
      await table(supabaseAdmin, "bookings")
        .update({ status: "no_show", no_show_at: new Date().toISOString() })
        .eq("id", data.id)
        .eq("user_id", context.userId)
        .eq("status", "confirmed");
      status = "no_show";
    } else if (status !== "no_show") {
      throw new Error(NO_SHOW_REASON[status] ?? "This booking can't be marked as a no-show.");
    }

    // Claim the follow-up email: only an unsent or failed one can be claimed,
    // and only by one request at a time.
    const { data: claimed, error: claimError } = await table(supabaseAdmin, "bookings")
      .update({ no_show_email_state: "sending" })
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .eq("status", "no_show")
      .or("no_show_email_state.is.null,no_show_email_state.eq.failed")
      .select("id");
    if (claimError) throw new Error("Couldn't record the no-show. Please try again.");
    if (((claimed as unknown[] | null) ?? []).length === 0) {
      return {
        ok: true,
        email: "already_sent",
        message: "Already marked as a no-show. The follow-up was not sent again.",
      };
    }

    const finish = async (state: "sent" | "suppressed" | "failed" | "no_link", extra = {}) => {
      await table(supabaseAdmin, "bookings")
        .update({
          no_show_email_state: state,
          ...(state === "sent" ? { no_show_email_at: new Date().toISOString() } : {}),
          ...extra,
        })
        .eq("id", data.id)
        .eq("user_id", context.userId);
    };

    // The rebooking link only works while the booking link is on.
    const { data: link } = await table(context.supabase, "booking_links")
      .select("id,title,enabled,expires_at")
      .eq("id", booking["link_id"])
      .maybeSingle();
    const linkUsable =
      Boolean(link?.["enabled"]) &&
      !(link?.["expires_at"] && Date.parse(String(link["expires_at"])) < Date.now());
    if (!link || !linkUsable) {
      await finish("no_link");
      return {
        ok: true,
        email: "no_link",
        message:
          "Marked as a no-show. No email was sent, because that booking link is turned off or expired, so there is nothing to rebook with.",
      };
    }

    try {
      const token = await rebookTokenFor(data.id);
      await table(supabaseAdmin, "bookings")
        .update({ rebook_token_hash: await hashToken(token) })
        .eq("id", data.id)
        .eq("user_id", context.userId);
      const { sendTemplateEmail } = await import("./email-templates/send-email");
      const result = await sendTemplateEmail("booking-no-show", String(booking["guest_email"]), {
        idempotencyKey: `booking-no-show-${data.id}`,
        templateData: {
          guestName: String(booking["guest_name"] ?? ""),
          bookingTitle: String(link["title"]),
          whenLabel: formatWhenInZone(
            String(booking["starts_at"]),
            (booking["guest_timezone"] as string | null) ?? null,
          ),
          rebookUrl: `${PUBLIC_SITE_URL}/book/${token}`,
        },
      });
      if (!result.sent) {
        await finish("suppressed");
        return {
          ok: true,
          email: "suppressed",
          message:
            "Marked as a no-show. The guest has turned off emails from Chronos-V, so no follow-up was sent.",
        };
      }
      await finish("sent");
      return {
        ok: true,
        email: "sent",
        message: "Marked as a no-show. A follow-up with a rebooking link was emailed to the guest.",
      };
    } catch (error) {
      console.error("No-show follow-up email failed", error);
      await finish("failed");
      return {
        ok: true,
        email: "failed",
        message: "Marked as a no-show, but the follow-up email could not be sent. You can try again.",
      };
    }
  });
