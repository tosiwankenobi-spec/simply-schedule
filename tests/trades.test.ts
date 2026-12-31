import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_BOOKING_CONFIG,
  generateBookingSlots,
  slotIsFree,
  type BookingLinkConfig,
} from "../src/lib/booking-links";
import {
  processBookingReminders,
  type ReminderBooking,
  type ReminderStore,
} from "../src/lib/booking-reminders.server";
import {
  DEFAULT_SERVICE_TEMPLATES,
  DEFAULT_TRADES_POLICY,
  defaultTradesSettings,
  dueTradesReminder,
  enabledTemplates,
  normalizeTemplates,
  normalizeTradesSettings,
  normalizeTravelBuffer,
  telHref,
  tradesSettingsToRow,
  tradesSlotConfig,
  validateServiceCallGuest,
  TRADES_SLOT_STEP_MIN,
} from "../src/lib/trades";

const MIN = 60_000;
const HOUR = 60 * MIN;
const read = (path: string) => readFileSync(path, "utf8");
// Regina is UTC-6 all year. Monday 2027-01-04 00:00 local = 06:00 UTC.
const MIDNIGHT = Date.UTC(2027, 0, 4, 6, 0, 0);
const regina = (hour: number, minute = 0, day = 0) => MIDNIGHT + day * 24 * HOUR + hour * HOUR + minute * MIN;
const BASE: BookingLinkConfig = { ...DEFAULT_BOOKING_CONFIG, tzOffsetMin: 360, daysAhead: 1 };
const starts = (config: BookingLinkConfig, busy: Array<{ startsAtMs: number; endsAtMs: number }>) =>
  generateBookingSlots(config, busy, MIDNIGHT, 0, TRADES_SLOT_STEP_MIN).map((s) => Date.parse(s.startsAt));

describe("cleaner service templates", () => {
  it("ships the four cleaning services with the agreed lengths, all offered", () => {
    expect(DEFAULT_SERVICE_TEMPLATES.map((t) => [t.name, t.durationMin, t.enabled])).toEqual([
      ["Standard clean", 120, true],
      ["Deep clean", 240, true],
      ["Move-out clean", 300, true],
      ["Recurring clean", 120, true],
    ]);
  });

  it("a guest booking lasts as long as the chosen service", () => {
    for (const template of DEFAULT_SERVICE_TEMPLATES) {
      const config = tradesSlotConfig(BASE, template, 30);
      const slots = generateBookingSlots(config, [], MIDNIGHT, 0, TRADES_SLOT_STEP_MIN);
      expect(slots.length).toBeGreaterThan(0);
      for (const slot of slots) {
        expect(Date.parse(slot.endsAt) - Date.parse(slot.startsAt)).toBe(template.durationMin * MIN);
        // Never runs past the end of the working day (17:00).
        expect(Date.parse(slot.endsAt)).toBeLessThanOrEqual(regina(17));
      }
    }
    // A five-hour move-out clean can start no later than noon.
    const moveOut = starts(tradesSlotConfig(BASE, { durationMin: 300 }, 30), []);
    expect(moveOut[0]).toBe(regina(9));
    expect(moveOut.at(-1)).toBe(regina(12));
  });

  it("keeps the owner's edits, hides disabled services and drops broken rows", () => {
    const templates = normalizeTemplates([
      { id: "standard", name: "  Regular clean ", durationMin: 90, enabled: true },
      { id: "deep", name: "Deep clean", durationMin: 240, enabled: false },
      { id: "deep", name: "Duplicate", durationMin: 60, enabled: true },
      { id: "x", name: "", durationMin: 60, enabled: true },
      { id: "long", name: "Too long", durationMin: 9999, enabled: true },
    ]);
    expect(templates.map((t) => [t.id, t.name, t.durationMin, t.enabled])).toEqual([
      ["standard", "Regular clean", 90, true],
      ["deep", "Deep clean", 240, false],
      ["long", "Too long", 480, true],
    ]);
    const settings = { ...defaultTradesSettings(), templates };
    expect(enabledTemplates(settings).map((t) => t.id)).toEqual(["standard", "long"]);
    // An owner may remove every service; nothing is silently put back.
    expect(normalizeTemplates([])).toEqual([]);
  });
});

describe("travel buffer", () => {
  it("defaults to 30 minutes and only accepts 0, 15, 30, 45 or 60", () => {
    expect(defaultTradesSettings().travelBufferMin).toBe(30);
    for (const ok of [0, 15, 30, 45, 60]) expect(normalizeTravelBuffer(ok)).toBe(ok);
    for (const bad of [10, 90, -15, "abc", null]) expect(normalizeTravelBuffer(bad)).toBe(30);
  });

  it("keeps the buffer clear before and after an existing job", () => {
    const job = [{ startsAtMs: regina(12), endsAtMs: regina(13) }];
    const standard = { durationMin: 120 };

    // 30-minute buffer: must end by 11:30 or start from 13:30.
    const with30 = starts(tradesSlotConfig(BASE, standard, 30), job);
    expect(with30).toContain(regina(9, 30));
    expect(with30).not.toContain(regina(10));
    expect(with30).not.toContain(regina(13));
    expect(with30).toContain(regina(13, 30));

    // 60-minute buffer: must end by 11:00 or start from 14:00.
    const with60 = starts(tradesSlotConfig(BASE, standard, 60), job);
    expect(with60).toContain(regina(9));
    expect(with60).not.toContain(regina(9, 30));
    expect(with60).not.toContain(regina(13, 30));
    expect(with60).toContain(regina(14));

    // No buffer: back-to-back is allowed.
    const with0 = starts(tradesSlotConfig(BASE, standard, 0), job);
    expect(with0).toContain(regina(10));
    expect(with0).toContain(regina(13));
    expect(with0).not.toContain(regina(10, 30));
  });

  it("the final check before saving a booking uses the same buffer and length", () => {
    const job = [{ startsAtMs: regina(12), endsAtMs: regina(13) }];
    const config = tradesSlotConfig(BASE, { durationMin: 240 }, 45);
    expect(slotIsFree(config, job, regina(13, 30))).toBe(false);
    expect(slotIsFree(config, job, regina(13, 45))).toBe(true);
    // A four-hour clean starting at 9:00 runs into the noon job.
    expect(slotIsFree(config, job, regina(9))).toBe(false);
  });

  it("ordinary booking links are unchanged: slots still follow one another", () => {
    const slots = generateBookingSlots({ ...BASE, durationMin: 30, bufferMin: 10 }, [], MIDNIGHT, 0);
    expect(Date.parse(slots[1]!.startsAt) - Date.parse(slots[0]!.startsAt)).toBe(40 * MIN);
  });
});

describe("reminder emails", () => {
  const start = regina(10, 0, 3); // Thursday 10:00 Regina
  const base = {
    startsAtMs: start,
    createdAtMs: regina(8),
    sentDayBefore: false,
    sentMorning: false,
    dayBeforeOn: true,
    morningOfOn: true,
    timeZone: "America/Regina",
  };

  it("all three emails are on by default, in America/Regina unless the account has a time zone", () => {
    const settings = defaultTradesSettings();
    expect([settings.emailConfirmation, settings.emailDayBefore, settings.emailMorningOf]).toEqual([true, true, true]);
    expect(settings.timezone).toBe("America/Regina");
    expect(defaultTradesSettings("America/Toronto").timezone).toBe("America/Toronto");
    expect(defaultTradesSettings("Not/AZone").timezone).toBe("America/Regina");
  });

  it("sends the day-before reminder the day before, and the morning-of one from 7:00 on the day", () => {
    expect(dueTradesReminder({ ...base, nowMs: regina(9, 0, 1) })).toBeNull(); // two days out
    expect(dueTradesReminder({ ...base, nowMs: regina(11, 0, 2) })).toBe("24h");
    expect(dueTradesReminder({ ...base, sentDayBefore: true, nowMs: regina(11, 0, 2) })).toBeNull();
    expect(dueTradesReminder({ ...base, sentDayBefore: true, nowMs: regina(6, 55, 3) })).toBeNull();
    expect(dueTradesReminder({ ...base, sentDayBefore: true, nowMs: regina(7, 0, 3) })).toBe("morning");
    expect(dueTradesReminder({ ...base, sentDayBefore: true, sentMorning: true, nowMs: regina(7, 5, 3) })).toBeNull();
    // Too close to the start, or already started: nothing.
    expect(dueTradesReminder({ ...base, nowMs: regina(9, 45, 3) })).toBeNull();
    expect(dueTradesReminder({ ...base, nowMs: regina(10, 30, 3) })).toBeNull();
  });

  it("a switched-off reminder is never sent", () => {
    expect(dueTradesReminder({ ...base, dayBeforeOn: false, nowMs: regina(11, 0, 2) })).toBeNull();
    expect(dueTradesReminder({ ...base, morningOfOn: false, sentDayBefore: true, nowMs: regina(8, 0, 3) })).toBeNull();
  });

  it("someone who books the same morning is not reminded minutes later", () => {
    expect(dueTradesReminder({ ...base, createdAtMs: regina(8, 0, 3), nowMs: regina(8, 5, 3) })).toBeNull();
  });

  it("the sweep sends service-call reminders once each, with the policy, and never the hour-before one", async () => {
    const booking: ReminderBooking = {
      id: "b1",
      linkTitle: "Deep clean",
      durationMin: 240,
      guestName: "Sam",
      guestEmail: "sam@example.com",
      guestTimezone: "America/Regina",
      startsAt: new Date(start).toISOString(),
      createdAt: new Date(regina(8)).toISOString(),
      appointmentId: null,
      sent24h: false,
      sent1h: false,
      sentMorning: false,
      trades: {
        dayBeforeOn: true,
        morningOfOn: true,
        timeZone: "America/Regina",
        businessName: "Prairie Shine",
        policyText: DEFAULT_TRADES_POLICY,
      },
    };
    const sent: Array<Record<string, unknown>> = [];
    const store: ReminderStore = {
      listCandidates: async () => [{ ...booking }],
      appointmentStart: async () => booking.startsAt,
      markCancelled: async () => {},
      claim: async (_id, kind) => {
        const key = kind === "24h" ? "sent24h" : kind === "morning" ? "sentMorning" : "sent1h";
        if (booking[key]) return false;
        booking[key] = true;
        return true;
      },
      release: async () => {},
      noteSuppressed: async () => {},
    };
    const send = async (input: { idempotencyKey: string; templateData: Record<string, unknown> }) => {
      sent.push({ key: input.idempotencyKey, ...input.templateData });
      return { sent: true };
    };
    for (const now of [regina(11, 0, 2), regina(11, 5, 2), regina(7, 0, 3), regina(7, 5, 3), regina(9, 0, 3)]) {
      await processBookingReminders(store, send, now);
    }
    expect(sent.map((s) => s["key"])).toEqual(["booking-reminder-24h-b1", "booking-reminder-morning-b1"]);
    expect(sent[0]?.["policyText"]).toBe(DEFAULT_TRADES_POLICY);
    expect(sent[0]?.["businessName"]).toBe("Prairie Shine");
    expect(booking.sent1h).toBe(false);
  });
});

describe("policy, branding and saved settings", () => {
  it("uses the agreed policy wording by default and when the owner clears it", () => {
    expect(DEFAULT_TRADES_POLICY).toBe(
      "Please give us as much notice as you can if you need to reschedule. Missed appointments may affect future booking priority.",
    );
    expect(defaultTradesSettings().policyText).toBe(DEFAULT_TRADES_POLICY);
    expect(normalizeTradesSettings({ policy_text: "   " }).policyText).toBe(DEFAULT_TRADES_POLICY);
  });

  it("what the owner saves is what comes back", () => {
    const saved = {
      ...defaultTradesSettings(),
      businessName: "Prairie Shine Cleaning",
      logoUrl: "https://example.com/logo.png",
      phone: "(306) 555-0142",
      intro: "Family-run cleaning in Regina.",
      serviceArea: "Regina and area",
      radiusKm: 40,
      communities: ["Regina", "White City"],
      travelBufferMin: 45,
      emailMorningOf: false,
      policyText: "Call us 24 hours ahead to move a booking.",
      templates: [{ id: "standard", name: "Regular clean", durationMin: 150, enabled: true }],
    };
    expect(normalizeTradesSettings(tradesSettingsToRow(saved))).toEqual(saved);
  });

  it("only shows https logos and builds a tap-to-call link", () => {
    expect(normalizeTradesSettings({ logo_url: "javascript:alert(1)" }).logoUrl).toBe("");
    expect(normalizeTradesSettings({ logo_url: "http://example.com/a.png" }).logoUrl).toBe("");
    expect(telHref("(306) 555-0142")).toBe("tel:3065550142");
  });

  it("a service call needs a service, a phone number and an address", () => {
    expect(validateServiceCallGuest({ guestPhone: "306 555 0142", serviceAddress: "12 Main St" })).toMatch(/service/i);
    expect(validateServiceCallGuest({ serviceId: "deep", guestPhone: "12", serviceAddress: "12 Main St" })).toMatch(/phone/i);
    expect(validateServiceCallGuest({ serviceId: "deep", guestPhone: "306 555 0142", serviceAddress: " " })).toMatch(/address/i);
    expect(validateServiceCallGuest({ serviceId: "deep", guestPhone: "306 555 0142", serviceAddress: "12 Main St" })).toBeNull();
  });
});

describe("the public Trades page stays honest and unbuyable", () => {
  const page = read("src/routes/trades.tsx");
  it("shows the planned price as coming soon, with no checkout", () => {
    expect(page).toContain("Chronos-V for Trades — CA$19.99/mo");
    expect(page).toContain("Coming soon — not yet available to buy");
    expect(page).not.toMatch(/createPlusCheckoutSession|billing\.functions|stripe/i);
  });
  it("still enforces Plus on the server when a service-call link is created", () => {
    const source = read("src/lib/release-a.functions.ts");
    const create = source.slice(source.indexOf("export const createBookingLink"), source.indexOf("export const setBookingLinkEnabled"));
    expect(create).toContain('requirePlus(context.userId, "booking_links")');
    expect(create).toContain("trades: data.trades");
  });
});
