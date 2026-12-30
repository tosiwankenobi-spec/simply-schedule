/**
 * Google Calendar and Gmail run through ONE shared workspace connection
 * (the owner's Google account), not a connection per person. Letting every
 * signed-in user sync through it copied the owner's calendar into other
 * accounts, so the shared connection is limited to the accounts listed in
 * the service-role-only `chronos_shared_google_accounts` table, matched on
 * the confirmed sign-in email. Fail-closed: any error means "not allowed".
 */

export const SHARED_GOOGLE_UNAVAILABLE =
  "Google isn't available for your account yet. You can connect Outlook, your phone's calendars, or import a calendar file instead.";

export type SharedGoogleIdentity = { email: string | null; emailConfirmed: boolean };

export async function resolveSharedGoogleAccess(
  userId: string,
  deps: {
    readIdentity: (userId: string) => Promise<SharedGoogleIdentity | null>;
    isListed: (email: string) => Promise<boolean>;
  },
): Promise<boolean> {
  const identity = await deps.readIdentity(userId);
  if (!identity || !identity.emailConfirmed) return false;
  const email = (identity.email ?? "").trim().toLowerCase();
  if (!email) return false;
  return deps.isListed(email);
}

export async function sharedGoogleAllowed(userId: string): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return await resolveSharedGoogleAccess(userId, {
      readIdentity: async (id) => {
        const { data, error } = await supabaseAdmin.auth.admin.getUserById(id);
        if (error || !data.user) return null;
        return {
          email: data.user.email ?? null,
          emailConfirmed: Boolean(data.user.email_confirmed_at),
        };
      },
      isListed: async (email) => {
        const { data, error } = await supabaseAdmin
          .from("chronos_shared_google_accounts")
          .select("email")
          .eq("email", email)
          .maybeSingle();
        if (error) throw new Error("Shared Google access lookup failed");
        return Boolean(data);
      },
    });
  } catch (error) {
    console.error("Shared Google access check unavailable; not allowing", error);
    return false;
  }
}

export async function assertSharedGoogle(userId: string): Promise<void> {
  if (!(await sharedGoogleAllowed(userId))) throw new Error(SHARED_GOOGLE_UNAVAILABLE);
}
