import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, BellOff, Send, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  getWebPushSetup,
  removePushSubscription,
  savePushSubscription,
  sendTestWebPush,
} from "@/lib/release-a.functions";
import {
  currentPushSubscription,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  webPushSupported,
} from "@/lib/web-push";

/**
 * Web push enrolment: subscribe this browser (VAPID), send a real test push
 * through the server, and list/remove subscribed devices. Reminders then
 * arrive with Done/Snooze actions even when Chronos-V is closed.
 */
export function WebPushCard() {
  const qc = useQueryClient();
  const [supported] = useState(() => webPushSupported());
  const [thisDevice, setThisDevice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const setup = useQuery({
    queryKey: ["web-push-setup"],
    queryFn: () => getWebPushSetup(),
    enabled: supported,
  });

  useEffect(() => {
    if (!supported) return;
    void currentPushSubscription()
      .then((sub) => setThisDevice(sub?.endpoint ?? null))
      .catch(() => setThisDevice(null));
  }, [supported, setup.data]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["web-push-setup"] });

  async function enable() {
    if (!setup.data) return;
    setBusy(true);
    try {
      const payload = await subscribeToWebPush(setup.data.vapidPublicKey);
      await savePushSubscription({
        data: { ...payload, userAgent: navigator.userAgent.slice(0, 300) },
      });
      setThisDevice(payload.endpoint);
      refresh();
      toast.success("Push enabled on this device.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not enable push.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const endpoint = await unsubscribeFromWebPush();
      if (endpoint) await removePushSubscription({ data: { endpoint } });
      setThisDevice(null);
      refresh();
      toast.success("Push turned off on this device.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not turn push off.");
    } finally {
      setBusy(false);
    }
  }

  const test = useMutation({
    mutationFn: () => sendTestWebPush(),
    onSuccess: (result) =>
      toast.success(`Test push sent to ${result.sent} device${result.sent === 1 ? "" : "s"}.`),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Test push failed."),
  });

  const devices = setup.data?.devices ?? [];
  const enrolled = thisDevice !== null && devices.some((d) => d.endpoint === thisDevice);

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card/90 p-5 shadow-[0_18px_45px_rgba(0,46,40,0.04)] sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-ink">
          <BellRing className="h-4.5 w-4.5" />
        </span>
        <div>
          <h2 className="font-serif text-2xl">Push to this device</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Real web push: reminders arrive even when Chronos-V is closed, with Done and
            Snooze actions on task reminders. Each browser or installed app enrols separately.
          </p>
        </div>
      </div>

      {!supported ? (
        <p className="rounded-xl bg-secondary/60 px-4 py-3 text-sm text-muted-foreground">
          This browser does not support web push. On iPhone, install Chronos-V to the Home
          Screen first, then enable push from the installed app.
        </p>
      ) : setup.isLoading ? (
        <p className="text-sm text-muted-foreground">Checking push setup…</p>
      ) : setup.isError ? (
        <p className="rounded-xl bg-secondary/60 px-4 py-3 text-sm text-muted-foreground">
          Push setup is not available yet. Try again in a moment.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {enrolled ? (
              <Button variant="outline" onClick={disable} disabled={busy}>
                <BellOff className="mr-1.5 h-4 w-4" /> Turn off on this device
              </Button>
            ) : (
              <Button onClick={enable} disabled={busy}>
                <BellRing className="mr-1.5 h-4 w-4" />
                {busy ? "Enabling…" : "Enable push on this device"}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => test.mutate()}
              disabled={test.isPending || devices.length === 0}
            >
              <Send className="mr-1.5 h-4 w-4" />
              {test.isPending ? "Sending…" : "Send test push"}
            </Button>
          </div>
          {devices.length > 0 && (
            <ul className="space-y-2">
              {devices.map((device) => (
                <li
                  key={device.id}
                  className="flex items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm"
                >
                  <Smartphone className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">
                    {device.endpoint === thisDevice ? "This device" : "Another device"}
                    <span className="text-muted-foreground">
                      {" "}
                      · since {new Date(device.createdAt).toLocaleDateString()}
                    </span>
                  </span>
                  <button
                    className="shrink-0 text-xs text-muted-foreground underline hover:text-destructive"
                    onClick={async () => {
                      await removePushSubscription({ data: { endpoint: device.endpoint } });
                      if (device.endpoint === thisDevice) await unsubscribeFromWebPush();
                      setThisDevice(null);
                      refresh();
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
