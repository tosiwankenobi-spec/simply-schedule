/**
 * Chronos-V for Trades settings: read and save, as the signed-in owner (RLS
 * limits every row to its own account). The public booking page reads them
 * on the server in release-a.functions.ts.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { isValidTimeZone } from "./booking-time";
import {
  normalizeLogoUrl,
  normalizeTemplates,
  normalizeTradesSettings,
  tradesSettingsToRow,
  DEFAULT_TRADES_POLICY,
  TRAVEL_BUFFER_CHOICES,
  type TradesSettings,
} from "./trades";

type Result = { data: Record<string, unknown> | null; error: { message: string } | null };
type Chain = { eq: (c: string, v: unknown) => { maybeSingle: () => Promise<Result> } };
type Table = {
  select: (c: string) => Chain;
  upsert: (row: Record<string, unknown>, o: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
};
const from = (client: unknown, name: string) => (client as { from: (n: string) => Table }).from(name);

export const getTradesSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ saved: boolean; settings: TradesSettings }> => {
    const { data, error } = await from(context.supabase, "trades_settings")
      .select("*")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return { saved: true, settings: normalizeTradesSettings(data) };
    // Nothing saved yet: the defaults, in the account's own time zone if known.
    const prefs = await from(context.supabase, "notification_prefs")
      .select("timezone")
      .eq("user_id", context.userId)
      .maybeSingle();
    return {
      saved: false,
      settings: normalizeTradesSettings(null, (prefs.data?.["timezone"] as string | null) ?? null),
    };
  });

const saveSchema = z.object({
  businessName: z.string().max(80),
  logoUrl: z.string().max(500),
  phone: z.string().max(30),
  intro: z.string().max(400),
  serviceArea: z.string().max(200),
  radiusKm: z.number().int().min(1).max(500).nullable(),
  communities: z.array(z.string().max(60)).max(30),
  travelBufferMin: z.number().refine((n) => (TRAVEL_BUFFER_CHOICES as readonly number[]).includes(n), {
    message: "Choose a travel buffer of 0, 15, 30, 45 or 60 minutes.",
  }),
  emailConfirmation: z.boolean(),
  emailDayBefore: z.boolean(),
  emailMorningOf: z.boolean(),
  timezone: z.string().max(100).refine(isValidTimeZone, { message: "Choose a valid time zone." }),
  policyText: z.string().max(600),
  templates: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        name: z.string().min(1, "Give every service a name.").max(60),
        durationMin: z.number().int().min(15).max(480),
        enabled: z.boolean(),
      }),
    )
    .max(12),
});

export const saveTradesSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveSchema.parse(input))
  .handler(async ({ data, context }): Promise<{ settings: TradesSettings }> => {
    if (data.logoUrl.trim() && !normalizeLogoUrl(data.logoUrl)) {
      throw new Error("The logo link must start with https://");
    }
    const settings: TradesSettings = {
      ...data,
      businessName: data.businessName.trim(),
      logoUrl: normalizeLogoUrl(data.logoUrl),
      phone: data.phone.trim(),
      intro: data.intro.trim(),
      serviceArea: data.serviceArea.trim(),
      communities: data.communities.map((c) => c.trim()).filter(Boolean),
      policyText: data.policyText.trim() || DEFAULT_TRADES_POLICY,
      templates: normalizeTemplates(data.templates),
    };
    const { error } = await from(context.supabase, "trades_settings").upsert(
      { user_id: context.userId, ...tradesSettingsToRow(settings) },
      { onConflict: "user_id" },
    );
    if (error) throw new Error(error.message);
    return { settings };
  });
