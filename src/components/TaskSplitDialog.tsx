import { useMemo, useState } from "react";
import { Scissors, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { applyTaskSplit } from "@/lib/release-a.functions";
import { splitTaskPreview, type SplitPart, type SplittableTask } from "@/lib/task-splitting";

/**
 * Automatic task splitting with an editable preview: Chronos-V proposes the
 * parts, the person renames/resizes/removes, and only Apply writes anything.
 * The original closes with a note pointing at its parts.
 */
export function TaskSplitDialog({
  task,
  open,
  onOpenChange,
  onApplied,
}: {
  task: SplittableTask | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplied: () => void;
}) {
  const preview = useMemo(() => (task ? splitTaskPreview(task) : null), [task]);
  const [parts, setParts] = useState<SplitPart[]>([]);
  const [forTaskId, setForTaskId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (task && preview && forTaskId !== task.id) {
    setForTaskId(task.id);
    setParts(preview.parts);
  }

  if (!task || !preview) return null;
  const total = parts.reduce((sum, p) => sum + (Number(p.estimated_min) || 0), 0);

  async function apply() {
    if (!task) return;
    setBusy(true);
    try {
      const result = await applyTaskSplit({ data: { taskId: task.id, parts } });
      toast.success(`Split into ${result.created} parts.`);
      onOpenChange(false);
      onApplied();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not split that task.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">
            Split “{task.title}”
          </DialogTitle>
          <DialogDescription>
            {preview.alreadySmall
              ? "This task is already small — splitting usually adds overhead. You can still split it below."
              : `Proposed ${preview.parts.length} finishable parts totalling ${preview.totalMinutes} min. Edit anything, then apply — nothing changes until you do.`}
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-2">
          {parts.map((part, index) => (
            <li key={index} className="rounded-xl border border-border bg-card px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
                Part {index + 1} · {part.phase}
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <Input
                  value={part.title}
                  maxLength={200}
                  aria-label={`Part ${index + 1} title`}
                  onChange={(e) =>
                    setParts(parts.map((p, i) => (i === index ? { ...p, title: e.target.value } : p)))
                  }
                  className="min-w-0 flex-1"
                />
                <Input
                  type="number"
                  min={5}
                  max={480}
                  step={5}
                  value={part.estimated_min}
                  aria-label={`Part ${index + 1} minutes`}
                  onChange={(e) =>
                    setParts(
                      parts.map((p, i) =>
                        i === index ? { ...p, estimated_min: Number(e.target.value) } : p,
                      ),
                    )
                  }
                  className="w-20 shrink-0"
                />
                <span className="shrink-0 text-xs text-muted-foreground">min</span>
                <button
                  aria-label={`Remove part ${index + 1}`}
                  className="shrink-0 text-muted-foreground hover:text-destructive disabled:opacity-30"
                  disabled={parts.length <= 2}
                  onClick={() => setParts(parts.filter((_, i) => i !== index))}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>

        <p className="text-sm text-muted-foreground">
          Total {total} min (original estimate {task.estimated_min} min). The original task
          closes with a note; parts keep its priority, energy and deadline.
        </p>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={apply} disabled={busy || parts.length < 2}>
            <Scissors className="mr-1.5 h-4 w-4" />
            {busy ? "Splitting…" : `Create ${parts.length} parts`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
