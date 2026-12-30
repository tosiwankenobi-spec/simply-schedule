import { createFileRoute } from "@tanstack/react-router";
import { SmartSchedulingPanel } from "@/components/SmartScheduling";
import { WorkspaceHeader } from "@/components/WorkspaceHeader";

export const Route = createFileRoute("/_authenticated/smart-scheduling")({
  component: SmartSchedulingPage,
  head: () => ({
    meta: [
      { title: "Smart Scheduling · Chronos-V" },
      {
        name: "description",
        content:
          "See events that overlap across your calendars and move one to the next free time in one tap.",
      },
      { property: "og:title", content: "Smart Scheduling · Chronos-V" },
      {
        property: "og:description",
        content: "Find overlapping events and move one to a free time in one tap.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function SmartSchedulingPage() {
  return (
    <div className="verolane-wash relative min-h-screen bg-background">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      <div className="relative mx-auto max-w-[860px] px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
        <WorkspaceHeader
          eyebrow="Smart scheduling"
          title={
            <>
              Conflicts, <span className="text-accent italic">cleared.</span>
            </>
          }
          description="Events that overlap across your calendars, with the next free times to move one to. Nothing moves until you tap a time."
        />
        <SmartSchedulingPanel />
      </div>
    </div>
  );
}
