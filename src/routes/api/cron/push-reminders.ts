import { createFileRoute } from "@tanstack/react-router";

/**
 * Scheduled push reminder sweep.
 *
 * Supabase pg_cron + pg_net POSTs here every 5 minutes (migration
 * 20261218010000_push_reminder_cron.sql) with the self-provisioned
 * secret from chronos_cron_config in the x-chronos-cron-secret
 * header; CRON_SECRET in Lovable secrets overrides it if set.
 * Fail-closed: no configured secret -> 503, wrong secret -> 401,
 * and no sweep runs in either case. See docs/push-reminders-cron.md.
 */
export const Route = createFileRoute("/api/cron/push-reminders")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyCronSecret, runPushReminderSweep } =
          await import("@/lib/push-reminder-sweep.server");
        const authorization = request.headers.get("authorization");
        const provided =
          request.headers.get("x-chronos-cron-secret") ??
          (authorization?.startsWith("Bearer ") ? authorization.slice(7) : null);
        const auth = await verifyCronSecret(provided);
        if (auth === "unconfigured") {
          return Response.json(
            { error: "Reminder sweep is not configured yet." },
            { status: 503 },
          );
        }
        if (auth !== "ok") {
          return Response.json({ error: "Unauthorized." }, { status: 401 });
        }
        // Guest booking reminder emails ride the same schedule. They run
        // on their own so a failure in one sweep never blocks the other.
        let bookingReminders: unknown = null;
        try {
          const { runBookingReminderSweep } = await import("@/lib/booking-reminders.server");
          bookingReminders = await runBookingReminderSweep();
        } catch (error) {
          console.error("Booking reminder sweep failed", error);
          bookingReminders = { error: "failed; next run retries" };
        }
        try {
          const summary = await runPushReminderSweep();
          return Response.json({ ok: true, ...summary, bookingReminders });
        } catch (error) {
          console.error("Push reminder sweep failed", error);
          return Response.json(
            { error: "Sweep failed; next run retries.", bookingReminders },
            { status: 500 },
          );
        }
      },
      GET: async () =>
        Response.json({
          ok: true,
          service: "chronos-v push reminder sweep",
          note: "POST only; cron secret required.",
        }),
    },
  },
});
