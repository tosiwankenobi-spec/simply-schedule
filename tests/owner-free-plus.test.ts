import { describe, expect, it } from "vitest";
import { PLUS_PRICES } from "../src/lib/billing";
import { getBillingState, resolveComplimentaryPlus } from "../src/lib/billing.server";

const GRANTS = new Set(["tosiwankenobi@gmail.com", "jeff@verolane.ca"]);
const isGranted = async (email: string) => GRANTS.has(email);

describe("owner free Plus", () => {
  it("grants Plus to both owner accounts by confirmed email, any letter case", async () => {
    for (const email of ["tosiwankenobi@gmail.com", "Jeff@Verolane.CA "]) {
      const granted = await resolveComplimentaryPlus("u", {
        readIdentity: async () => ({ email, emailConfirmed: true }),
        isGranted,
      });
      expect(granted).toBe(true);
    }
  });

  it("does not grant on an unconfirmed email, another address, or a missing account", async () => {
    expect(
      await resolveComplimentaryPlus("u", {
        readIdentity: async () => ({ email: "jeff@verolane.ca", emailConfirmed: false }),
        isGranted,
      }),
    ).toBe(false);
    expect(
      await resolveComplimentaryPlus("u", {
        readIdentity: async () => ({ email: "someone@example.com", emailConfirmed: true }),
        isGranted,
      }),
    ).toBe(false);
    expect(
      await resolveComplimentaryPlus("u", { readIdentity: async () => null, isGranted }),
    ).toBe(false);
  });

  it("shows the owner as Plus, free, with no Stripe subscription", async () => {
    const state = await getBillingState("owner", {
      configured: true,
      readRow: async () => null,
      hasGrant: async () => true,
    });
    expect(state.plan).toBe("plus");
    expect(state.complimentary).toBe(true);
    expect(state.interval).toBeNull();
    expect(state.currentPeriodEnd).toBeNull();
  });

  it("keeps everyone else on Free at the normal Plus prices", async () => {
    const state = await getBillingState("other", {
      configured: true,
      readRow: async () => null,
      hasGrant: async () => false,
    });
    expect(state.plan).toBe("free");
    expect(state.complimentary).toBe(false);
    expect(PLUS_PRICES.month.label).toBe("CA$9.99");
    expect(PLUS_PRICES.year.label).toBe("CA$79");
  });

  it("never grants when the grant check itself fails", async () => {
    const state = await getBillingState("other", {
      configured: true,
      readRow: async () => null,
      hasGrant: async () => {
        throw new Error("lookup down");
      },
    });
    expect(state.plan).toBe("free");
  });
});
