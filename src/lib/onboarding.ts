/**
 * Getting-started checklist rules. Every item is ticked from real data
 * (a recorded calendar sync or import, saved working hours, an existing
 * booking link) — never from a click.
 */

export type OnboardingFacts = {
  calendarConnected: boolean;
  workingHoursSet: boolean;
  bookingLinkCreated: boolean;
  /** False on the Free plan, where booking links are not included. */
  bookingLinksIncluded?: boolean;
};

export type OnboardingRecord = {
  dismissedAt: string | null;
  completedAt: string | null;
} | null;

export type OnboardingItemId = "calendar" | "hours" | "booking";

export type OnboardingItem = {
  id: OnboardingItemId;
  title: string;
  description: string;
  cta: string;
  done: boolean;
};

export type OnboardingView = {
  /** Show the card at all. */
  visible: boolean;
  /** Every step is done and the user has not closed the card yet. */
  finished: boolean;
  completed: number;
  total: number;
  items: OnboardingItem[];
  /** What the server should record after computing this view. */
  record: "none" | "first-seen" | "completed-silently";
};

export function buildOnboardingItems(facts: OnboardingFacts): OnboardingItem[] {
  const items: OnboardingItem[] = [
    {
      id: "calendar",
      title: "Connect a calendar",
      description: "Bring in your real commitments so plans and booking times work around them.",
      cta: "Connect a calendar",
      done: facts.calendarConnected,
    },
    {
      id: "hours",
      title: "Set your working hours",
      description: "Your start, finish and lunch give every plan realistic edges.",
      cta: "Set working hours",
      done: facts.workingHoursSet,
    },
    {
      id: "booking",
      title: "Create your first booking link",
      description: "Share one link and people pick a free time. They never see your events.",
      cta: "Create a booking link",
      done: facts.bookingLinkCreated,
    },
  ];
  return facts.bookingLinksIncluded === false
    ? items.filter((item) => item.id !== "booking")
    : items;
}

export function resolveOnboarding(facts: OnboardingFacts, record: OnboardingRecord): OnboardingView {
  const items = buildOnboardingItems(facts);
  const completed = items.filter((item) => item.done).length;
  const total = items.length;
  const allDone = completed === total;
  const base = { completed, total, items };

  // Finished and closed, or hidden by the user: stays gone.
  if (record?.completedAt) return { ...base, visible: false, finished: allDone, record: "none" };
  if (record?.dismissedAt) return { ...base, visible: false, finished: allDone, record: "none" };

  if (!record) {
    // Established users who had everything set up before the checklist
    // existed are never shown it.
    if (allDone) return { ...base, visible: false, finished: true, record: "completed-silently" };
    return { ...base, visible: true, finished: false, record: "first-seen" };
  }
  return { ...base, visible: true, finished: allDone, record: "none" };
}
