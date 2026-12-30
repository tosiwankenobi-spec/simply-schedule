import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("polish audit P1/P2", () => {
  it("pricing is SSR with loading/error states", () => {
    const src = read("src/routes/pricing.tsx");
    expect(src).not.toContain("ssr: false");
    expect(src).toContain("Checking checkout availability");
    expect(src).toContain("availabilityError");
    expect(src).toContain('id="main-content"');
  });

  it("homepage is a public landing page that never waits on the auth check", () => {
    const src = read("src/routes/index.tsx");
    // The sign-in check only redirects signed-in visitors; a failure leaves
    // the public page in place instead of a spinner.
    expect(src).toContain(".catch(");
    expect(src).not.toContain("setStalled");
    expect(src).toContain("<ProviderSignInButtons");
    expect(src).toContain('to="/pricing"');
    expect(src).toContain("PLUS_PRICES.month.label");
    expect(src).toContain("PLUS_PRICES.year.label");
  });

  it("sitemap lists public pages only; robots blocks private areas", () => {
    const sitemap = read("public/sitemap.xml");
    expect(sitemap).toContain("/pricing");
    expect(sitemap).toContain("/support");
    expect(sitemap).not.toContain("/auth");
    const robots = read("public/robots.txt");
    expect(robots).toContain("Disallow: /auth");
    expect(robots).toContain("Disallow: /focus");
  });

  it("auth and focus are noindex", () => {
    expect(read("src/routes/auth.tsx")).toContain("noindex, nofollow");
    expect(read("src/routes/_authenticated/focus.tsx")).toContain("noindex, nofollow");
  });

  it("og/twitter use the self-hosted image; icons are committed files", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("https://verolane.online/og-image.svg");
    expect(root).toContain("twitter:image");
    expect(read("public/og-image.svg")).toContain("<svg");
    expect(read("public/favicon.svg")).toContain("<svg");
    expect(read("public/icons/icon.svg")).toContain("<svg");
    expect(root).not.toContain("/favicon.png");
  });

  it("signed-out deep links preserve next", () => {
    const src = read("src/routes/_authenticated/route.tsx");
    expect(src).toContain("safeAuthNext(location.pathname + location.searchStr)");
  });

  it("focus has loading, error, and timer a11y", () => {
    const src = read("src/routes/_authenticated/focus.tsx");
    expect(src).toContain("tasks.isPending");
    expect(src).toContain("tasks.isError");
    expect(src).toContain('role="timer"');
  });

  it("global CSS: reduced motion, dvh, ember contrast", () => {
    const css = read("src/styles.css");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("100dvh");
    expect(css).toContain("--ember: #0E7A68");
  });

  it("skip link and main landmark exist", () => {
    expect(read("src/routes/__root.tsx")).toContain("Skip to main content");
    expect(read("src/components/AppShell.tsx")).toContain('<main id="main-content"');
  });

  it("learning purge cron migration is idempotent", () => {
    const sql = read("supabase/migrations/20261218020000_learning_event_purge_cron.sql");
    expect(sql).toContain("chronos_v_purge_learning_events");
    expect(sql).toContain("cron.unschedule");
    expect(sql).toContain("EXCEPTION WHEN OTHERS");
    expect(sql).toContain("180 days");
  });
});
