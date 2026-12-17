import { describe, expect, it } from "vitest";

import {
  buildEmailVerificationRedirect,
  buildPasswordRecoveryRedirect,
  isPasswordRecoveryRedirect,
  readAuthRedirectError,
} from "../src/lib/auth-verification";

describe("email verification helpers", () => {
  it("builds a verification callback and preserves a safe destination", () => {
    expect(buildEmailVerificationRedirect("https://chronos.example", "/today?focus=1")).toBe(
      "https://chronos.example/auth?verified=1&next=%2Ftoday%3Ffocus%3D1",
    );
  });

  it("rejects protocol-relative destinations", () => {
    expect(buildEmailVerificationRedirect("https://chronos.example", "//attacker.example")).toBe(
      "https://chronos.example/auth?verified=1",
    );
  });

  it("rejects backslash, control-character, and /auth-loop destinations via safeAuthNext", () => {
    for (const next of [
      "/\\attacker.example",
      "/today\nSet-Cookie: x",
      "/auth",
      "/auth?next=/today",
    ]) {
      expect(buildEmailVerificationRedirect("https://chronos.example", next)).toBe(
        "https://chronos.example/auth?verified=1",
      );
    }
  });

  it("builds a password-recovery callback preserving a safe destination", () => {
    expect(buildPasswordRecoveryRedirect("https://chronos.example", "/today?focus=1")).toBe(
      "https://chronos.example/auth?next=%2Ftoday%3Ffocus%3D1",
    );
    expect(buildPasswordRecoveryRedirect("https://chronos.example")).toBe(
      "https://chronos.example/auth",
    );
    expect(buildPasswordRecoveryRedirect("https://chronos.example", "//attacker.example")).toBe(
      "https://chronos.example/auth",
    );
  });

  it("detects password-recovery returns in query or fragment", () => {
    expect(isPasswordRecoveryRedirect("", "#access_token=x&type=recovery")).toBe(true);
    expect(isPasswordRecoveryRedirect("?type=recovery", "")).toBe(true);
    expect(isPasswordRecoveryRedirect("?verified=1", "#type=signup")).toBe(false);
    expect(isPasswordRecoveryRedirect("", "")).toBe(false);
  });

  it("reads verification errors from query strings or URL fragments", () => {
    expect(readAuthRedirectError("?error_description=Link+expired", "")).toBe("Link expired");
    expect(readAuthRedirectError("", "#error=access_denied")).toBe("access_denied");
  });
});
