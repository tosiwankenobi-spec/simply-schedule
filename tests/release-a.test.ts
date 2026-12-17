import { describe, expect, it } from "vitest";
import { splitTaskPreview, stepsFromNotes, validateSplitParts } from "../src/lib/task-splitting";
import { focusSegments, formatCountdown, pickFocusTask } from "../src/lib/focus-mode";
import { buildPreparationPlan } from "../src/lib/preparation";
import {
  generateBookingSlots,
  isPlausibleBookingToken,
  normalizeBookingConfig,
} from "../src/lib/booking-links";
import {
  base64UrlDecode,
  base64UrlEncode,
  encryptPushPayload,
} from "../src/lib/web-push.server";

const task = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Write the report",
  notes: null,
  estimated_min: 180,
  priority: 1,
  energy: "deep",
  deadline: null,
};

describe("task splitting", () => {
  it("splits a big task into parts that sum to the estimate", () => {
    const preview = splitTaskPreview(task);
    expect(preview.alreadySmall).toBe(false);
    expect(preview.parts.length).toBeGreaterThanOrEqual(4);
    expect(preview.parts.reduce((s, p) => s + p.estimated_min, 0)).toBe(180);
    expect(preview.parts.every((p) => p.estimated_min <= 60)).toBe(true);
  });

  it("uses note steps as part titles", () => {
    const preview = splitTaskPreview({
      ...task,
      notes: "- Gather numbers\n- Draft sections\n- Send for review",
    });
    expect(preview.parts.map((p) => p.title)).toEqual([
      "Write the report — Gather numbers",
      "Write the report — Draft sections",
      "Write the report — Send for review",
    ]);
    expect(stepsFromNotes("1. One\n2) Two")).toEqual(["One", "Two"]);
  });

  it("leaves small tasks alone and validates edits", () => {
    expect(splitTaskPreview({ ...task, estimated_min: 30 }).alreadySmall).toBe(true);
    expect(() => validateSplitParts([{ title: "Only", estimated_min: 30, phase: "x" }])).toThrow();
    expect(
      validateSplitParts([
        { title: " A ", estimated_min: 30, phase: "x" },
        { title: "B", estimated_min: 45, phase: "y" },
      ]),
    ).toHaveLength(2);
  });
});

describe("focus mode", () => {
  const now = Date.parse("2026-12-18T15:00:00Z");
  it("picks a task that fits the gap before the next event", () => {
    const pick = pickFocusTask(
      [
        { id: "big", title: "Big", estimated_min: 120, priority: 1, energy: "deep", deadline: null, status: "open" },
        { id: "small", title: "Small", estimated_min: 20, priority: 2, energy: "light", deadline: null, status: "open" },
      ],
      [{ id: "e", title: "Call", starts_at: "2026-12-18T15:45:00Z", ends_at: null, is_all_day: false }],
      now,
    );
    expect(pick?.task.id).toBe("small");
    expect(pick?.gapMinutes).toBe(45);
  });

  it("builds focus/break segments and formats the countdown", () => {
    const segments = focusSegments(60);
    expect(segments.filter((s) => s.kind === "focus").reduce((s, x) => s + x.minutes, 0)).toBe(60);
    expect(segments.some((s) => s.kind === "break")).toBe(true);
    expect(formatCountdown(65)).toBe("1:05");
    expect(formatCountdown(0)).toBe("0:00");
  });
});

describe("preparation assistant", () => {
  it("computes prepare and leave-by times with a checklist", () => {
    const now = Date.parse("2026-12-18T15:00:00Z");
    const plan = buildPreparationPlan(
      {
        id: "a",
        title: "Doctor appointment",
        starts_at: "2026-12-18T16:30:00Z",
        location: "Clinic on 5th",
        notes: null,
        travel_minutes: 20,
        preparation_minutes: 15,
      },
      undefined,
      now,
    );
    expect(plan?.leaveAt).toBe("2026-12-18T16:00:00.000Z"); // 20 travel + 10 buffer
    expect(plan?.prepareAt).toBe("2026-12-18T15:45:00.000Z");
    expect(plan?.status).toBe("upcoming");
    expect(plan?.checklist.some((s) => /Health card/.test(s.label))).toBe(true);
    expect(plan?.headline).toMatch(/Leave in 60 min/);
  });

  it("treats online meetings as join-from-here", () => {
    const plan = buildPreparationPlan(
      {
        id: "b",
        title: "Team meeting",
        starts_at: "2026-12-18T15:20:00Z",
        location: "https://meet.google.com/abc",
        notes: null,
      },
      undefined,
      Date.parse("2026-12-18T15:00:00Z"),
    );
    expect(plan?.online).toBe(true);
    expect(plan?.leaveAt).toBeNull();
    expect(plan?.checklist.some((s) => /meeting link/.test(s.label))).toBe(true);
  });
});

describe("booking links", () => {
  it("generates slots inside work hours that skip busy time", () => {
    const config = normalizeBookingConfig({
      durationMin: 30,
      bufferMin: 0,
      daysAhead: 2,
      workStartMin: 540,
      workEndMin: 720,
      tzOffsetMin: 0,
    });
    const now = Date.parse("2026-12-18T08:00:00Z");
    const busy = [
      { startsAtMs: Date.parse("2026-12-18T10:00:00Z"), endsAtMs: Date.parse("2026-12-18T11:00:00Z") },
    ];
    const slots = generateBookingSlots(config, busy, now, 0);
    const starts = slots.map((s) => s.startsAt);
    expect(starts).toContain("2026-12-18T09:00:00.000Z");
    expect(starts).not.toContain("2026-12-18T10:00:00.000Z");
    expect(starts).not.toContain("2026-12-18T10:30:00.000Z");
    expect(starts).toContain("2026-12-19T09:00:00.000Z");
  });

  it("rejects implausible tokens", () => {
    expect(isPlausibleBookingToken("short")).toBe(false);
    expect(isPlausibleBookingToken("a".repeat(43))).toBe(true);
    expect(isPlausibleBookingToken("../etc/passwd".padEnd(40, "x"))).toBe(false);
  });
});

describe("web push crypto", () => {
  it("encrypts a payload the subscription keys can decrypt (RFC 8291)", async () => {
    const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ]);
    const uaPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey));
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const body = await encryptPushPayload(
      { p256dh: base64UrlEncode(uaPublic), auth: base64UrlEncode(auth) },
      JSON.stringify({ title: "Hi" }),
    );
    // Header: salt(16) | rs(4) | idlen(1) | server public key
    const salt = body.subarray(0, 16);
    const idlen = body[20]!;
    const asPublic = body.subarray(21, 21 + idlen);
    const ciphertext = body.subarray(21 + idlen);
    expect(idlen).toBe(65);

    const enc = new TextEncoder();
    const hmac = async (key: Uint8Array, data: Uint8Array) => {
      const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      return new Uint8Array(await crypto.subtle.sign("HMAC", k, data as BufferSource));
    };
    const expand = async (prk: Uint8Array, info: Uint8Array, len: number) => {
      const input = new Uint8Array(info.length + 1);
      input.set(info);
      input[info.length] = 1;
      return (await hmac(prk, input)).subarray(0, len);
    };
    const asKey = await crypto.subtle.importKey("raw", asPublic as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const secret = new Uint8Array(
      await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256),
    );
    const prkKey = await hmac(auth, secret);
    const keyInfo = new Uint8Array([...enc.encode("WebPush: info"), 0, ...uaPublic, ...asPublic]);
    const ikm = await expand(prkKey, keyInfo, 32);
    const prk = await hmac(salt, ikm);
    const cek = await expand(prk, new Uint8Array([...enc.encode("Content-Encoding: aes128gcm"), 0]), 16);
    const nonce = await expand(prk, new Uint8Array([...enc.encode("Content-Encoding: nonce"), 0]), 12);
    const aes = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["decrypt"]);
    const plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce as BufferSource }, aes, ciphertext as BufferSource),
    );
    expect(plain[plain.length - 1]).toBe(2);
    expect(new TextDecoder().decode(plain.subarray(0, -1))).toBe(JSON.stringify({ title: "Hi" }));
    expect(base64UrlDecode(base64UrlEncode(uaPublic))).toEqual(uaPublic);
  });
});
