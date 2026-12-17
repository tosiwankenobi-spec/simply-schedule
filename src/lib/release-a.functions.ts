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
  isPlausibleBookingToken,
  normalizeBookingConfig,
  slotIsFree,
  type BookingLinkConfig,
  type BusyInterval,
} from "./booking-links";
import { validateSplitParts } from "./task-splitting";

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
});

export type BookingLinkSummary = {
  id: string;
  title: string;
  durationMin: number;
  enabled: boolean;
  expiresAt: string | null;
  createdAt: string;
  bookings: number;
};

export const listBookingLinks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BookingLinkSummary[]> => {
    const links = await rows(
      table(context.supabase, "booking_links")
        .select("id,title,duration_min,enabled,expires_at,created_at")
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
    }));
  });

/** The raw token is returned once, here — only its hash is stored. */
export const createBookingLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => bookingCreateSchema.parse(i))
  .handler(async ({ data, context }) => {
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
};

async function loadPublicLink(token: string): Promise<LinkRow | null> {
  if (!isPlausibleBookingToken(token)) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await table(supabaseAdmin, "booking_links")
    .select(
      "id,user_id,title,duration_min,buffer_min,days_ahead,work_start_min,work_end_min,tz_offset_min,enabled,expires_at",
    )
    .eq("token_hash", await hashToken(token))
    .maybeSingle();
  if (!data || !data["enabled"]) return null;
  if (data["expires_at"] && Date.parse(String(data["expires_at"])) < Date.now()) return null;
  return {
    id: String(data["id"]),
    user_id: String(data["user_id"]),
    title: String(data["title"]),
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
    };
  });

const bookSchema = z.object({
  token: z.string().max(200),
  startsAt: z.string().datetime(),
  guestName: z.string().min(1).max(120),
  guestEmail: z.string().email().max(200),
  note: z.string().max(500).optional(),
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
    // The slot must be one we would offer right now — no invented times.
    const offered = generateBookingSlots(
      link.config,
      await busyIntervals(link.user_id, link.config),
      Date.now(),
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
        title: `${link.title} — ${data.guestName.trim()}`,
        notes: `Booked via private link by ${data.guestName.trim()} <${data.guestEmail.trim()}>.${
          data.note?.trim() ? `\n${data.note.trim()}` : ""
        }`,
        starts_at: new Date(startsAtMs).toISOString(),
        ends_at: endsAt,
        source: "booking-link",
      })
      .select("id")
      .single();
    if (apptError) throw new Error(apptError.message);

    const { error: bookingError } = await table(supabaseAdmin, "bookings").insert({
      link_id: link.id,
      user_id: link.user_id,
      appointment_id: appointment?.["id"] ?? null,
      guest_name: data.guestName.trim(),
      guest_email: data.guestEmail.trim(),
      starts_at: new Date(startsAtMs).toISOString(),
      ends_at: endsAt,
    });
    if (bookingError) {
      // Unique (link_id, starts_at) lost a race — remove the appointment.
      if (appointment?.["id"]) {
        await table(supabaseAdmin, "appointments").delete().eq("id", appointment["id"]);
      }
      throw new Error("That time was just taken. Pick another.");
    }

    // Tell the owner, best-effort.
    try {
      const { sendWebPushToUser } = await import("./web-push.server");
      await sendWebPushToUser(link.user_id, {
        title: `New booking: ${link.title}`,
        body: `${data.guestName.trim()} booked ${new Date(startsAtMs).toLocaleString()}.`,
        url: "/today",
      });
    } catch {
      /* push is optional */
    }
    return { ok: true, startsAt: new Date(startsAtMs).toISOString(), endsAt, title: link.title };
  });
