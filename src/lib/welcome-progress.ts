export type WelcomeProgressCounts = {
  profileCount: number;
  calendarSyncCount: number;
  importedCalendarEventCount: number;
  taskCount: number;
};

export type WelcomeProgress = {
  rhythmReady: boolean;
  calendarReady: boolean;
  taskCaptured: boolean;
  completed: number;
  total: 3;
};

export function summarizeWelcomeProgress(counts: WelcomeProgressCounts): WelcomeProgress {
  const rhythmReady = counts.profileCount > 0;
  const calendarReady = counts.calendarSyncCount > 0 || counts.importedCalendarEventCount > 0;
  const taskCaptured = counts.taskCount > 0;

  return {
    rhythmReady,
    calendarReady,
    taskCaptured,
    completed: [rhythmReady, calendarReady, taskCaptured].filter(Boolean).length,
    total: 3,
  };
}

export type WelcomeNextAction = {
  title: string;
  description: string;
  cta: string;
  to: "/planner/preferences" | "/setup/sync" | "/welcome" | "/today";
};

/**
 * The single clearest next step toward a first synthesized plan. Skipping the
 * calendar is a legitimate choice, so it never blocks the path to today.
 */
export function nextWelcomeAction(
  progress: Pick<WelcomeProgress, "rhythmReady" | "calendarReady" | "taskCaptured">,
  options: { calendarSkipped?: boolean } = {},
): WelcomeNextAction {
  if (!progress.rhythmReady) {
    return {
      title: "Set your working rhythm",
      description: "Working hours, breaks and lunch give the first plan realistic edges.",
      cta: "Choose working hours",
      to: "/planner/preferences",
    };
  }
  if (!progress.calendarReady && !options.calendarSkipped) {
    return {
      title: "Connect a calendar — or skip it",
      description:
        "A calendar lets Chronos-V protect real commitments. Skipping is fine; you can connect later.",
      cta: "Connect a calendar",
      to: "/setup/sync",
    };
  }
  if (!progress.taskCaptured) {
    return {
      title: "Add your first task",
      description: "One priority is enough for Chronos-V to find it a real place in your day.",
      cta: "Add it below",
      to: "/welcome",
    };
  }
  return {
    title: "See today's plan",
    description: "Your rhythm and first priority are ready. Open today for your next action.",
    cta: "Open today's plan",
    to: "/today",
  };
}
