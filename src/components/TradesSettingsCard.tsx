import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Link2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PlusPrompt, usePlan } from "@/components/PlusGate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createBookingLink } from "@/lib/release-a.functions";
import { getTradesSettings, saveTradesSettings } from "@/lib/trades.functions";
import {
  MAX_SERVICE_TEMPLATES,
  TRADES_BOOKING_HEADING,
  TRADES_TIME_ZONES,
  TRAVEL_BUFFER_CHOICES,
  type TradesSettings,
} from "@/lib/trades";

const REMINDERS: Array<{ key: "emailConfirmation" | "emailDayBefore" | "emailMorningOf"; label: string; hint: string }> = [
  { key: "emailConfirmation", label: "Confirmation email", hint: "Sent to the customer as soon as they book." },
  { key: "emailDayBefore", label: "Day-before reminder email", hint: "Sent the day before the service call." },
  { key: "emailMorningOf", label: "Morning-of reminder email", hint: "Sent from 7:00 on the day, in your time zone." },
];

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 border-t border-border pt-5">
      <legend className="float-left w-full font-serif text-lg text-foreground">{title}</legend>
      {hint ? <p className="clear-both text-sm leading-6 text-muted-foreground">{hint}</p> : null}
      <div className="clear-both space-y-3">{children}</div>
    </fieldset>
  );
}

/**
 * Chronos-V for Trades settings (cleaners first): services, service area,
 * travel buffer, booking-page branding, email reminders and policy. A
 * service-call page is an ordinary booking link that uses these settings.
 */
export function TradesSettingsCard() {
  const qc = useQueryClient();
  const plan = usePlan();
  const load = useServerFn(getTradesSettings);
  const save = useServerFn(saveTradesSettings);
  const createLink = useServerFn(createBookingLink);
  const query = useQuery({ queryKey: ["trades-settings"], queryFn: () => load() });
  const [form, setForm] = useState<TradesSettings | null>(null);
  const [communities, setCommunities] = useState("");
  const [freshLink, setFreshLink] = useState<string | null>(null);

  useEffect(() => {
    if (query.data && !form) {
      setForm(query.data.settings);
      setCommunities(query.data.settings.communities.join(", "));
    }
  }, [query.data, form]);

  const saving = useMutation({
    mutationFn: (settings: TradesSettings) => save({ data: settings }),
    onSuccess: (result) => {
      setForm(result.settings);
      setCommunities(result.settings.communities.join(", "));
      void qc.invalidateQueries({ queryKey: ["trades-settings"] });
      toast.success("Trades settings saved.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save your Trades settings."),
  });

  const linking = useMutation({
    mutationFn: () =>
      createLink({
        data: {
          title: TRADES_BOOKING_HEADING,
          trades: true,
          durationMin: 120,
          bufferMin: 30,
          daysAhead: 14,
          workStartMin: 9 * 60,
          workEndMin: 17 * 60,
          tzOffsetMin: new Date().getTimezoneOffset(),
          expiresInDays: 90,
        },
      }),
    onSuccess: (result) => {
      setFreshLink(`${window.location.origin}${result.path}`);
      void qc.invalidateQueries({ queryKey: ["booking-links"] });
      void qc.invalidateQueries({ queryKey: ["onboarding-checklist"] });
      toast.success("Service-call page created — copy the link now, it is shown once.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not create the page."),
  });

  if (!form) {
    return (
      <section className="rounded-2xl border border-border bg-card/90 p-5 sm:p-6">
        <h2 className="font-serif text-2xl">Chronos-V for Trades</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {query.isError ? "Your Trades settings could not be loaded. Refresh to try again." : "Loading your Trades settings…"}
        </p>
      </section>
    );
  }

  const set = <K extends keyof TradesSettings>(key: K, value: TradesSettings[K]) =>
    setForm((current) => (current ? { ...current, [key]: value } : current));
  const setTemplate = (id: string, patch: Partial<TradesSettings["templates"][number]>) =>
    set("templates", form.templates.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const zones = (TRADES_TIME_ZONES as readonly string[]).includes(form.timezone)
    ? [...TRADES_TIME_ZONES]
    : [form.timezone, ...TRADES_TIME_ZONES];

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card/90 p-5 shadow-[0_18px_45px_rgba(0,46,40,0.04)] sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-ink">
          <Sparkles className="h-4.5 w-4.5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-serif text-2xl">Chronos-V for Trades</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            For cleaning businesses: a “{TRADES_BOOKING_HEADING}” page where customers pick a
            service and a free time. Reminders go out by email only. Your existing booking links
            are not affected by anything here.
          </p>
        </div>
      </div>

      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          saving.mutate({
            ...form,
            communities: communities.split(",").map((c) => c.trim()).filter(Boolean).slice(0, 30),
          });
        }}
      >
        <Group title="Services" hint="The length of the service a customer picks decides how long their booking blocks in your schedule.">
          <ul className="space-y-2">
            {form.templates.map((template) => (
              <li key={template.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 rounded-xl border border-border p-3 sm:grid-cols-[minmax(0,1fr)_7rem_auto_auto]">
                <div className="min-w-0 space-y-1">
                  <Label htmlFor={`svc-name-${template.id}`}>Service name</Label>
                  <Input
                    id={`svc-name-${template.id}`}
                    value={template.name}
                    maxLength={60}
                    required
                    onChange={(e) => setTemplate(template.id, { name: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`svc-min-${template.id}`}>Minutes</Label>
                  <Input
                    id={`svc-min-${template.id}`}
                    type="number"
                    min={15}
                    max={480}
                    step={15}
                    value={template.durationMin}
                    onChange={(e) =>
                      setTemplate(template.id, {
                        durationMin: Math.min(480, Math.max(15, Math.round(Number(e.target.value) || 15))),
                      })
                    }
                  />
                </div>
                <label className="flex min-h-10 items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={template.enabled}
                    aria-label={`Offer ${template.name || "this service"}`}
                    onCheckedChange={(enabled) => setTemplate(template.id, { enabled })}
                  />
                  {template.enabled ? "Offered" : "Hidden"}
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${template.name || "this service"}`}
                  onClick={() => set("templates", form.templates.filter((t) => t.id !== template.id))}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={form.templates.length >= MAX_SERVICE_TEMPLATES}
            onClick={() =>
              set("templates", [
                ...form.templates,
                { id: `svc-${Date.now().toString(36)}`, name: "New service", durationMin: 120, enabled: true },
              ])
            }
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden /> Add a service
          </Button>
        </Group>

        <Group title="Service area and travel" hint="The service area is shown to customers as text. It does not check addresses or plan routes.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trades-area">Service area</Label>
              <Input id="trades-area" value={form.serviceArea} maxLength={200} placeholder="Regina and area" onChange={(e) => set("serviceArea", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="trades-radius">Radius (km, optional)</Label>
              <Input
                id="trades-radius"
                type="number"
                min={1}
                max={500}
                value={form.radiusKm ?? ""}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  set("radiusKm", e.target.value && n >= 1 ? Math.min(500, n) : null);
                }}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trades-communities">Communities served (separate with commas)</Label>
            <Input id="trades-communities" value={communities} placeholder="Regina, White City, Pilot Butte" onChange={(e) => setCommunities(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trades-buffer">Travel buffer between jobs</Label>
            <Select value={String(form.travelBufferMin)} onValueChange={(v) => set("travelBufferMin", Number(v))}>
              <SelectTrigger id="trades-buffer" className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TRAVEL_BUFFER_CHOICES.map((min) => (
                  <SelectItem key={min} value={String(min)}>
                    {min === 0 ? "No buffer" : `${min} minutes`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Kept free before and after everything already in your schedule, so no job is offered too close to another.
            </p>
          </div>
        </Group>

        <Group title="Booking page branding">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trades-name">Business name</Label>
              <Input id="trades-name" value={form.businessName} maxLength={80} onChange={(e) => set("businessName", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="trades-phone">Phone (customers can tap to call)</Label>
              <Input id="trades-phone" type="tel" value={form.phone} maxLength={30} onChange={(e) => set("phone", e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trades-logo">Logo link (https://…, optional)</Label>
            <Input id="trades-logo" type="url" value={form.logoUrl} maxLength={500} placeholder="https://example.com/logo.png" onChange={(e) => set("logoUrl", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trades-intro">Short intro</Label>
            <Textarea id="trades-intro" rows={2} className="resize-none" value={form.intro} maxLength={400} onChange={(e) => set("intro", e.target.value)} />
          </div>
        </Group>

        <Group title="Email reminders" hint="Email only — no text messages are sent.">
          {REMINDERS.map((item) => (
            <label key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border px-3 py-2.5">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{item.label}</span>
                <span className="block text-xs text-muted-foreground">{item.hint}</span>
              </span>
              <Switch checked={form[item.key]} aria-label={item.label} onCheckedChange={(on) => set(item.key, on)} />
            </label>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor="trades-zone">Time zone for reminders</Label>
            <Select value={form.timezone} onValueChange={(v) => set("timezone", v)}>
              <SelectTrigger id="trades-zone" className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {zones.map((zone) => (
                  <SelectItem key={zone} value={zone}>
                    {zone.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Group>

        <Group title="No-show and reschedule policy" hint="Shown on your booking page and in the confirmation email.">
          <Label htmlFor="trades-policy" className="sr-only">
            No-show and reschedule policy
          </Label>
          <Textarea id="trades-policy" rows={3} className="resize-none" value={form.policyText} maxLength={600} onChange={(e) => set("policyText", e.target.value)} />
        </Group>

        <Button type="submit" disabled={saving.isPending}>
          {saving.isPending ? "Saving…" : "Save Trades settings"}
        </Button>
      </form>

      <div className="space-y-3 border-t border-border pt-5">
        <h3 className="font-serif text-lg">Your service-call page</h3>
        {plan.isFree ? (
          <PlusPrompt feature="booking_links" compact />
        ) : (
          <>
            <p className="text-sm leading-6 text-muted-foreground">
              Creates a booking link that uses the settings above — weekdays 9–5 your time, next
              14 days. Save your settings first. It appears in your booking links, where you can
              turn it off or delete it.
            </p>
            <Button type="button" variant="outline" onClick={() => linking.mutate()} disabled={linking.isPending}>
              <Link2 className="mr-1.5 h-4 w-4" aria-hidden />
              {linking.isPending ? "Creating…" : "Create service-call page"}
            </Button>
          </>
        )}
        {freshLink && (
          <div className="flex items-center gap-2 rounded-xl bg-ink px-4 py-3 text-paper">
            <span className="min-w-0 flex-1 truncate text-sm" data-testid="trades-fresh-link">{freshLink}</span>
            <Button
              size="sm"
              variant="ghost"
              className="shrink-0 bg-paper text-ink hover:bg-paper/90"
              onClick={async () => {
                await navigator.clipboard.writeText(freshLink);
                toast.success("Link copied.");
              }}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Copy
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
