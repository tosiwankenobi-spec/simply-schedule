import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  CalendarPlus,
  CircleAlert,
  Clock3,
  Inbox,
  ListPlus,
  Mail,
  MapPin,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceHeader } from "@/components/WorkspaceHeader";
import { PlusNotice } from "@/components/PlusGate";
import {
  acceptGmailCandidate,
  dismissGmailCandidate,
  scanGmailInbox,
  type SmartInboxCandidate,
  type SmartInboxScanResult,
} from "@/lib/gmail.functions";
import {
  acceptOutlookSmartInboxCandidate,
  dismissOutlookSmartInboxCandidate,
  scanOutlookSmartInbox,
} from "@/lib/outlook-inbox.functions";

type InboxSource = "gmail" | "outlook";

export const Route = createFileRoute("/_authenticated/inbox")({
  component: SmartInboxPage,
  head: () => ({
    meta: [
      { title: "Smart Inbox · Chronos-V" },
      {
        name: "description",
        content:
          "Review appointment, delivery, school, renewal and deadline suggestions from Gmail and Outlook.",
      },
    ],
  }),
});

function timeLabel(candidate: SmartInboxCandidate) {
  if (candidate.destination === "tasks" && candidate.deadline) {
    return `Due ${format(new Date(`${candidate.deadline}T00:00:00`), "EEE, MMM d")}`;
  }
  if (!candidate.starts_at) return "Date needs review";
  const start = new Date(candidate.starts_at);
  if (!candidate.ends_at) return format(start, "EEE, MMM d 'at' h:mm a");
  const end = new Date(candidate.ends_at);
  const endPattern =
    start.toDateString() === end.toDateString() ? "h:mm a" : "EEE, MMM d 'at' h:mm a";
  return `${format(start, "EEE, MMM d 'at' h:mm a")} – ${format(end, endPattern)}`;
}

const KIND_LABELS: Record<SmartInboxCandidate["kind"], string> = {
  appointment: "Appointment",
  reservation: "Reservation",
  school_event: "School event",
  delivery: "Delivery",
  renewal: "Renewal",
  deadline: "Deadline",
};

function CandidateCard({
  candidate,
  busy,
  onAccept,
  onDismiss,
}: {
  candidate: SmartInboxCandidate;
  busy: boolean;
  onAccept: (candidate: SmartInboxCandidate) => void;
  onDismiss: (candidate: SmartInboxCandidate) => void;
}) {
  return (
    <Card
      className={`rounded-2xl bg-card/90 shadow-[0_18px_45px_rgba(0,46,40,0.04)] ${candidate.conflicts > 0 ? "border-amber-500/50" : ""}`}
    >
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="break-words">{candidate.title}</CardTitle>
            <CardDescription className="mt-1 break-words">
              {candidate.from || "Unknown sender"}
              {candidate.subject ? ` · ${candidate.subject}` : ""}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">{KIND_LABELS[candidate.kind]}</Badge>
            {candidate.destination === "schedule" ? (
              <Badge variant={candidate.conflicts > 0 ? "destructive" : "secondary"}>
                {candidate.conflicts > 0
                  ? `${candidate.conflicts} conflict${candidate.conflicts === 1 ? "" : "s"}`
                  : "No conflict"}
              </Badge>
            ) : (
              <Badge variant="secondary">Task</Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2 text-sm">
          <p className="flex items-start gap-2">
            <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>{timeLabel(candidate)}</span>
          </p>
          {candidate.location ? (
            <p className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="break-words">{candidate.location}</span>
            </p>
          ) : null}
          {candidate.notes ? <p className="text-muted-foreground">{candidate.notes}</p> : null}
        </div>

        {candidate.destination === "schedule" && candidate.conflicts > 0 ? (
          <div className="flex gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>This overlaps your schedule. Review the time before adding it anyway.</span>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => onAccept(candidate)}>
            {candidate.destination === "schedule" ? (
              <CalendarPlus className="mr-1.5 h-4 w-4" />
            ) : (
              <ListPlus className="mr-1.5 h-4 w-4" />
            )}
            {candidate.destination === "tasks"
              ? "Add to tasks"
              : candidate.conflicts > 0
                ? "Add anyway"
                : "Add to schedule"}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => onDismiss(candidate)}>
            <X className="mr-1.5 h-4 w-4" /> Dismiss
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ScanSummary({ result }: { result: SmartInboxScanResult }) {
  const handled = result.alreadyHandled + result.dismissed;
  return (
    <p className="text-sm text-muted-foreground">
      Scanned {result.scanned} recent matching email{result.scanned === 1 ? "" : "s"}. Found{" "}
      {result.candidates.length} suggestion{result.candidates.length === 1 ? "" : "s"}
      {handled > 0 ? `; ${handled} already handled` : ""}
      {result.skipped > 0 ? `; ${result.skipped} not clear enough to suggest` : ""}.
      {result.warning ? <span className="block pt-1 text-foreground">{result.warning}</span> : null}
    </p>
  );
}

function SmartInboxPage() {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<SmartInboxScanResult | null>(null);
  const [source, setSource] = useState<InboxSource>("gmail");

  const scan = useMutation({
    mutationFn: (selected: InboxSource) =>
      selected === "gmail"
        ? scanGmailInbox({ data: { tzOffsetMin: new Date().getTimezoneOffset() } })
        : scanOutlookSmartInbox({ data: { tzOffsetMin: new Date().getTimezoneOffset() } }),
    onSuccess: (data) => {
      setResult(data);
      queryClient.invalidateQueries({ queryKey: ["privacy-status"] });
      if (data.candidates.length > 0) {
        toast.success(
          `${data.candidates.length} suggestion${data.candidates.length === 1 ? "" : "s"} ready to review`,
        );
      } else {
        toast.message("No new schedule or task suggestions found");
      }
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Couldn't scan that inbox"),
  });

  const accept = useMutation({
    mutationFn: ({
      candidate,
      selected,
    }: {
      candidate: SmartInboxCandidate;
      selected: InboxSource;
    }) => {
      const data = {
        messageId: candidate.messageId,
        threadId: candidate.threadId,
        from: candidate.from,
        subject: candidate.subject,
        kind: candidate.kind,
        destination: candidate.destination,
        title: candidate.title,
        starts_at: candidate.starts_at,
        ends_at: candidate.ends_at,
        deadline: candidate.deadline,
        estimated_min: candidate.estimated_min,
        location: candidate.location,
        notes: candidate.notes,
      };
      if (selected === "gmail") return acceptGmailCandidate({ data });
      if (!candidate.connectionFingerprint || !candidate.proof) {
        throw new Error("That Outlook suggestion needs a fresh scan.");
      }
      return acceptOutlookSmartInboxCandidate({
        data: {
          ...data,
          connectionFingerprint: candidate.connectionFingerprint,
          proof: candidate.proof,
        },
      });
    },
    onSuccess: (data, variables) => {
      const { candidate } = variables;
      setResult((current) =>
        current
          ? {
              ...current,
              candidates: current.candidates.filter(
                (item) => item.messageId !== candidate.messageId,
              ),
            }
          : current,
      );
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["now-recommendation"] });
      queryClient.invalidateQueries({ queryKey: ["day-replan-preview"] });
      queryClient.invalidateQueries({ queryKey: ["privacy-status"] });
      const destination = data.itemType === "task" ? "tasks" : "your schedule";
      toast.success(data.alreadyAdded ? `Already in ${destination}` : `Added to ${destination}`, {
        description:
          data.conflicts > 0
            ? `Kept despite ${data.conflicts} overlapping appointment${data.conflicts === 1 ? "" : "s"}.`
            : undefined,
      });
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Couldn't add that suggestion"),
  });

  const dismiss = useMutation({
    mutationFn: ({
      candidate,
      selected,
    }: {
      candidate: SmartInboxCandidate;
      selected: InboxSource;
    }) => {
      if (selected === "gmail") {
        return dismissGmailCandidate({ data: { messageId: candidate.messageId } });
      }
      if (!candidate.connectionFingerprint)
        throw new Error("That Outlook suggestion needs a fresh scan.");
      return dismissOutlookSmartInboxCandidate({
        data: {
          messageId: candidate.messageId,
          connectionFingerprint: candidate.connectionFingerprint,
        },
      });
    },
    onSuccess: (_data, variables) => {
      const { candidate } = variables;
      setResult((current) =>
        current
          ? {
              ...current,
              candidates: current.candidates.filter(
                (item) => item.messageId !== candidate.messageId,
              ),
              dismissed: current.dismissed + 1,
            }
          : current,
      );
      toast.success("Suggestion dismissed");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Couldn't dismiss that suggestion"),
  });

  const busy = scan.isPending || accept.isPending || dismiss.isPending;

  return (
    <div className="verolane-wash relative min-h-screen bg-background">
      <div className="pointer-events-none absolute inset-0 paper-grain opacity-20" />
      <div className="relative mx-auto max-w-[1180px] px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
        <WorkspaceHeader
          eyebrow="Smart inbox"
          title={
            <>
              Your inbox, with a <span className="text-accent italic">checkpoint.</span>
            </>
          }
          description="Chronos-V looks for appointments, reservations, school events, deliveries, renewals and deadlines. Nothing is added until you approve it here."
          action={
            <Button asChild variant="outline" className="bg-card/80">
              <Link to="/privacy">
                <ShieldCheck className="mr-1.5 h-4 w-4" /> Privacy controls
              </Link>
            </Button>
          }
        />

        <PlusNotice feature="smart_inbox" className="mt-8" />

        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
          <Card className="rounded-2xl bg-ink text-paper shadow-[0_24px_55px_rgba(0,46,40,0.14)] lg:sticky lg:top-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-paper">
                <Mail className="h-5 w-5" /> Scan recent email
              </CardTitle>
              <CardDescription className="text-paper/65">
                A scan reads up to 15 recent messages that match scheduling or deadline terms. Raw
                message bodies are not stored.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                className="grid grid-cols-2 gap-2 rounded-xl bg-paper/10 p-1"
                aria-label="Email source"
              >
                {(["gmail", "outlook"] as const).map((option) => (
                  <Button
                    key={option}
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-pressed={source === option}
                    className={
                      source === option
                        ? "bg-paper text-ink hover:bg-paper/90"
                        : "text-paper hover:bg-paper/10 hover:text-paper"
                    }
                    onClick={() => {
                      setSource(option);
                      setResult(null);
                    }}
                  >
                    {option === "gmail" ? "Gmail" : "Outlook"}
                  </Button>
                ))}
              </div>
              <Button
                onClick={() => scan.mutate(source)}
                disabled={busy}
                className="bg-paper text-ink hover:bg-paper/90"
              >
                <RefreshCw className={`mr-1.5 h-4 w-4 ${scan.isPending ? "animate-spin" : ""}`} />
                {scan.isPending
                  ? "Scanning…"
                  : result
                    ? "Scan again"
                    : `Scan ${source === "gmail" ? "Gmail" : "Outlook"}`}
              </Button>
              <p className="flex items-start gap-2 text-xs text-paper/60">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Email access follows your{" "}
                  <Link to="/privacy" className="text-paper underline">
                    Privacy controls
                  </Link>{" "}
                  and uses your signed-in account's RLS-protected data path.
                </span>
              </p>
              {result ? (
                <div className="[&>p]:text-paper/65">
                  <ScanSummary result={result} />
                </div>
              ) : null}
            </CardContent>
          </Card>

          <div className="min-w-0 space-y-4">
            {result ? (
              result.candidates.length > 0 ? (
                result.candidates.map((candidate) => (
                  <CandidateCard
                    key={candidate.messageId}
                    candidate={candidate}
                    busy={busy}
                    onAccept={(item) => accept.mutate({ candidate: item, selected: source })}
                    onDismiss={(item) => dismiss.mutate({ candidate: item, selected: source })}
                  />
                ))
              ) : (
                <Card className="border-dashed">
                  <CardContent className="py-12 text-center">
                    <Inbox className="mx-auto h-7 w-7 text-muted-foreground" />
                    <p className="mt-3 font-serif text-lg">You're all caught up.</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      No unreviewed schedule or task suggestions remain from this scan.
                    </p>
                  </CardContent>
                </Card>
              )
            ) : (
              <Card className="rounded-2xl border-dashed bg-card/60">
                <CardContent className="py-16 text-center">
                  <Inbox className="mx-auto h-8 w-8 text-accent" />
                  <p className="mt-4 font-serif text-xl">Nothing enters your schedule silently.</p>
                  <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                    Start a scan when you are ready. Every suggestion stays here until you add or
                    dismiss it.
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
