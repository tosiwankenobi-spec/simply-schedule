import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { getMyBillingState } from "@/lib/billing.functions";
import { PLUS_FEATURE_LABEL, PLUS_PRICES, type PlusFeature } from "@/lib/billing";

export const BILLING_STATE_QUERY_KEY = ["billing-state"] as const;

/**
 * The signed-in person's plan, decided on the server. This only chooses what
 * to show: every Plus feature is also refused by its own server function.
 */
export function usePlan() {
  const query = useQuery({
    queryKey: BILLING_STATE_QUERY_KEY,
    queryFn: () => getMyBillingState(),
    staleTime: 60_000,
  });
  return {
    isLoading: query.isLoading,
    isPlus: query.data?.plan === "plus",
    /** Known to be on Free (not merely still loading). */
    isFree: query.data ? query.data.plan !== "plus" : false,
  };
}

const PROMPT_DETAIL: Record<PlusFeature, string> = {
  unlimited_connections: "Free includes one connected calendar. Plus lets you connect them all.",
  smart_inbox: "Plus scans your Outlook email for appointments and deadlines you approve one by one.",
  replan_learning: "Plus remembers how you resolve conflicts and offers it as your default.",
  forecasting: "Plus warns you 14 days ahead when your workload won't fit before a deadline.",
  household: "Plus lets you share chosen events with the people you live with.",
  booking_links: "Plus gives you private links where people book a free time in your day.",
  extended_conflict_window: "Free checks the next 7 days. Plus checks the next 14.",
};

export function PlusPrompt({
  feature,
  compact = false,
  className = "",
}: {
  feature: PlusFeature;
  compact?: boolean;
  className?: string;
}) {
  const label = PLUS_FEATURE_LABEL[feature];
  return (
    <section
      aria-label={`${label} is part of Chronos-V Plus`}
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border bg-card/90 ${
        compact ? "p-4" : "p-5 sm:p-6"
      } ${className}`}
    >
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Sparkles className="h-4 w-4 shrink-0 text-accent" aria-hidden />
          <span className="min-w-0">{label} is part of Chronos-V Plus</span>
        </p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          {PROMPT_DETAIL[feature]} {PLUS_PRICES.month.label}/month or {PLUS_PRICES.year.label}/year.
        </p>
      </div>
      <Link
        to="/pricing"
        className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        See Plus
      </Link>
    </section>
  );
}

/** Shows `children` on Plus, an upgrade prompt on Free, nothing while loading. */
export function PlusGate({
  feature,
  children,
  compact = false,
  className = "",
}: {
  feature: PlusFeature;
  children: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  const plan = usePlan();
  if (plan.isLoading) return null;
  if (plan.isPlus) return <>{children}</>;
  return <PlusPrompt feature={feature} compact={compact} className={className} />;
}

/** On Free, shows the prompt above content that stays usable (to tidy up or leave). */
export function PlusNotice({ feature, className = "" }: { feature: PlusFeature; className?: string }) {
  const plan = usePlan();
  if (!plan.isFree) return null;
  return <PlusPrompt feature={feature} compact className={className} />;
}
