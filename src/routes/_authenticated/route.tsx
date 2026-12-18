import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { RoutineScheduleMaintainer } from "@/components/RoutineScheduleMaintainer";
import { AppShell } from "@/components/AppShell";
import { safeAuthNext } from "@/lib/google-auth-return";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      // Preserve the deep link so sign-in returns here, not just /app.
      throw redirect({
        to: "/auth",
        search: { next: safeAuthNext(location.pathname + location.searchStr) },
      });
    }
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext();
  return (
    <AppShell userId={user.id}>
      <RoutineScheduleMaintainer />
      <Outlet />
    </AppShell>
  );
}
