/**
 * Automatic task splitting: turn one big task into a short sequence of
 * finishable parts. Pure and deterministic so the preview the person approves
 * is exactly what gets created — nothing is written until they apply it.
 */

export type SplittableTask = {
  id: string;
  title: string;
  notes: string | null;
  estimated_min: number;
  priority: number;
  energy: string;
  deadline: string | null;
};

export type SplitPart = {
  title: string;
  estimated_min: number;
  /** Why this part exists, shown in the preview. */
  phase: string;
};

export type SplitPreview = {
  taskId: string;
  originalTitle: string;
  totalMinutes: number;
  parts: SplitPart[];
  /** True when the task is already small enough that splitting adds overhead. */
  alreadySmall: boolean;
};

export const SPLIT_THRESHOLD_MIN = 45;
const MAX_PART_MIN = 45;
const MIN_PART_MIN = 15;

const PHASES: Array<{ phase: string; verb: string }> = [
  { phase: "Set up", verb: "Gather what you need and define done for" },
  { phase: "First pass", verb: "Make a rough first pass at" },
  { phase: "Main work", verb: "Do the core work on" },
  { phase: "Continue", verb: "Keep going on" },
  { phase: "Review", verb: "Review and fix" },
  { phase: "Finish", verb: "Finish and send off" },
];

function round5(n: number) {
  return Math.max(MIN_PART_MIN, Math.round(n / 5) * 5);
}

/** Note lines that look like steps become the part titles, in order. */
export function stepsFromNotes(notes: string | null): string[] {
  if (!notes) return [];
  return notes
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length >= 3 && line.length <= 120)
    .slice(0, 8);
}

export function splitTaskPreview(task: SplittableTask): SplitPreview {
  const total = Math.max(10, Math.round(task.estimated_min) || 30);
  if (total <= SPLIT_THRESHOLD_MIN) {
    return {
      taskId: task.id,
      originalTitle: task.title,
      totalMinutes: total,
      alreadySmall: true,
      parts: [{ title: task.title, estimated_min: total, phase: "As is" }],
    };
  }

  const steps = stepsFromNotes(task.notes);
  const count = Math.min(
    8,
    Math.max(2, steps.length >= 2 ? steps.length : Math.ceil(total / MAX_PART_MIN)),
  );

  // Even shares rounded to 5 minutes; the last part absorbs the remainder so
  // the parts always add back up to the original estimate.
  const base = round5(total / count);
  const parts: SplitPart[] = [];
  let assigned = 0;
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    const minutes = last ? Math.max(MIN_PART_MIN, total - assigned) : base;
    assigned += minutes;
    const step = steps[i];
    const template = PHASES[Math.min(i, PHASES.length - 1)]!;
    const phase = step ? `Step ${i + 1}` : i === count - 1 ? "Finish" : template.phase;
    const title = step
      ? `${task.title} — ${step}`.slice(0, 200)
      : `${template.verb} ${task.title.charAt(0).toLowerCase()}${task.title.slice(1)}`.slice(
          0,
          200,
        );
    parts.push({ title, estimated_min: minutes, phase });
  }

  return {
    taskId: task.id,
    originalTitle: task.title,
    totalMinutes: parts.reduce((sum, p) => sum + p.estimated_min, 0),
    alreadySmall: false,
    parts,
  };
}

/** Validate an edited preview before it is applied. Throws with a plain reason. */
export function validateSplitParts(parts: SplitPart[]): SplitPart[] {
  const cleaned = parts
    .map((p) => ({
      title: p.title.trim().slice(0, 200),
      estimated_min: Math.round(p.estimated_min),
      phase: p.phase?.trim() || "Part",
    }))
    .filter((p) => p.title.length > 0);
  if (cleaned.length < 2) throw new Error("A split needs at least two parts.");
  if (cleaned.length > 12) throw new Error("That is too many parts — keep it to 12 or fewer.");
  for (const part of cleaned) {
    if (!Number.isFinite(part.estimated_min) || part.estimated_min < 5 || part.estimated_min > 480) {
      throw new Error(`"${part.title}" needs an estimate between 5 and 480 minutes.`);
    }
  }
  return cleaned;
}
