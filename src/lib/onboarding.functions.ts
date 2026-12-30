import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveOnboarding, type OnboardingView } from "./onboarding";

export type OnboardingChecklist = Omit<OnboardingView, "record">;

export const getOnboardingChecklist = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OnboardingChecklist> => {
    const { resolveGoogleCalendarAccess } = await import("./google-access.server");
    const { hasPlus } = await import("./plus-gate.server");
    const [profiles, syncs, imported, links, record, googleAllowed, plus] = await Promise.all([
      context.supabase
        .from("planner_profiles")
        .select("id", { count: "exact", head: true })
        .eq("user_id", context.userId),
      context.supabase
        .from("sync_state")
        .select("provider,last_synced_at,last_success_at")
        .eq("user_id", context.userId),
      context.supabase
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .eq("user_id", context.userId)
        .in("source", ["calendar_import", "device_calendar", "microsoft_outlook"]),
      context.supabase
        .from("booking_links")
        .select("id", { count: "exact", head: true })
        .eq("user_id", context.userId),
      context.supabase
        .from("onboarding_checklist")
        .select("dismissed_at,completed_at")
        .eq("user_id", context.userId)
        .maybeSingle(),
      resolveGoogleCalendarAccess(context.userId).then(
        (access) => access.mode === "owner" || access.mode === "personal",
      ),
      hasPlus(context.userId),
    ]);
    const failure = [profiles.error, syncs.error, imported.error, links.error, record.error].find(
      Boolean,
    );
    if (failure) throw new Error("Couldn't load your getting-started checklist.");

    // A calendar counts once a sync has actually succeeded for it.
    const syncedCalendar = (syncs.data ?? []).some((row) => {
      if (!row.last_synced_at && !row.last_success_at) return false;
      if (row.provider.startsWith("microsoft_outlook:")) return true;
      return googleAllowed && row.provider.startsWith("google_calendar");
    });

    const view = resolveOnboarding(
      {
        calendarConnected: syncedCalendar || (imported.count ?? 0) > 0,
        workingHoursSet: (profiles.count ?? 0) > 0,
        bookingLinkCreated: (links.count ?? 0) > 0,
        // Booking links are a Plus feature: Free accounts are never asked to
        // finish a step they cannot do.
        bookingLinksIncluded: plus,
      },
      record.data
        ? { dismissedAt: record.data.dismissed_at, completedAt: record.data.completed_at }
        : null,
    );

    if (view.record !== "none") {
      const now = new Date().toISOString();
      await context.supabase.from("onboarding_checklist").upsert(
        {
          user_id: context.userId,
          ...(view.record === "completed-silently" ? { completed_at: now } : {}),
          updated_at: now,
        },
        { onConflict: "user_id", ignoreDuplicates: true },
      );
    }
    const { record: _record, ...rest } = view;
    return rest;
  });

export const updateOnboardingChecklist = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ action: z.enum(["dismiss", "complete"]) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    const now = new Date().toISOString();
    const { error } = await context.supabase.from("onboarding_checklist").upsert(
      {
        user_id: context.userId,
        ...(data.action === "dismiss" ? { dismissed_at: now } : { completed_at: now }),
        updated_at: now,
      },
      { onConflict: "user_id" },
    );
    if (error) throw new Error("Couldn't save that. Please try again.");
    return { ok: true };
  });
