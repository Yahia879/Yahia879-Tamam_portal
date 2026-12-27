import { pbkdf2Sync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPasswordHash, verifyPassword } from "./auth.password";
import { limitAuthAttempts } from "./auth.rate-limit";
import { accountCanSignIn, getLocalSessionKey } from "./auth.session";
import {
  loginSchema,
  readProof,
  registerRequesterSchema,
} from "./auth.validation";

afterEach(() => vi.unstubAllEnvs());

describe("account validation", () => {
  it("requires the correct identifier for each portal and normalizes work email", () => {
    expect(
      loginSchema.parse({
        portal: "staff",
        email: " TEST@EXAMPLE.COM ",
        password: "existing",
      })
    ).toMatchObject({ email: "test@example.com" });
    expect(
      loginSchema.safeParse({
        portal: "staff",
        phone: "0512345678",
        password: "existing",
      }).success
    ).toBe(false);
    expect(
      loginSchema.safeParse({
        portal: "requester",
        email: "test@example.com",
        password: "existing",
      }).success
    ).toBe(false);
    expect(
      loginSchema.safeParse({ email: "test@example.com", password: "existing" })
        .success
    ).toBe(false);
  });

  it("requires requester proof and rejects public role and status overrides", () => {
    const input = {
      email: "requester@example.com",
      password: "fixture password",
      name: "مستخدم تجريبي",
      phone: "0512345678",
      requesterType: "imam",
      proof: Buffer.from("%PDF-fixture").toString("base64"),
    };
    expect(registerRequesterSchema.safeParse(input).success).toBe(true);
    expect(
      registerRequesterSchema.safeParse({ ...input, role: "super_admin" })
        .success
    ).toBe(false);
    expect(
      registerRequesterSchema.safeParse({ ...input, proof: "" }).success
    ).toBe(false);
    expect(
      registerRequesterSchema.safeParse({ ...input, nationalId: "123" }).success
    ).toBe(false);
    expect(readProof(input.proof)?.extension).toBe("pdf");
    expect(readProof(Buffer.from("<html>").toString("base64"))).toBeNull();
    expect(readProof(input.proof + "!")).toBeNull();
  });

  it("requires a password for staff login", () => {
    const email = "staff@example.com";
    expect(loginSchema.safeParse({ portal: "staff", email }).success).toBe(
      false
    );
    expect(
      loginSchema.safeParse({ portal: "staff", email, code: "a".repeat(64) })
        .success
    ).toBe(false);
  });
});

describe("account security", () => {
  it("checks both persisted password formats and rejects wrong or malformed hashes", async () => {
    const password = "fixture password";
    const modern = await createPasswordHash(password);
    const salt = "a".repeat(32);
    const legacy = `${salt}:${pbkdf2Sync(password, salt, 1000, 64, "sha512").toString("hex")}`;
    expect(await verifyPassword(password, modern)).toBe(true);
    expect(await verifyPassword(password, legacy)).toBe(true);
    expect(await verifyPassword("wrong password", modern)).toBe(false);
    expect(await verifyPassword(password, "broken")).toBe(false);
  });

  it("keeps requester review access but excludes pending staff and revoked accounts", () => {
    expect(
      accountCanSignIn({
        role: "service_requester",
        status: "pending",
        deletedAt: null,
      })
    ).toBe(true);
    expect(
      accountCanSignIn({
        role: "financial",
        status: "pending",
        deletedAt: null,
      })
    ).toBe(false);
    expect(
      accountCanSignIn({
        role: "service_requester",
        status: "blocked",
        deletedAt: null,
      })
    ).toBe(false);
    expect(
      accountCanSignIn({
        role: "financial",
        status: "active",
        deletedAt: new Date(),
      })
    ).toBe(false);
  });

  it("requires an explicitly configured local session secret", () => {
    vi.stubEnv("JWT_SECRET", undefined);
    expect(getLocalSessionKey()).toBeNull();
    vi.stubEnv("JWT_SECRET", "fallback-secret");
    expect(getLocalSessionKey()).toBeNull();
    vi.stubEnv("JWT_SECRET", "test-only-session-secret");
    expect(getLocalSessionKey()).toBeInstanceOf(Uint8Array);
  });

  it("limits attempts across source addresses and expires the limit", () => {
    vi.useFakeTimers();
    try {
      const account = "rate-fixture@example.com";
      limitAuthAttempts("test", "127.0.0.1", account, 4, 2);
      limitAuthAttempts("test", "127.0.0.2", account, 4, 2);
      expect(() =>
        limitAuthAttempts("test", "127.0.0.3", account, 4, 2)
      ).toThrow("محاولات كثيرة");
      vi.advanceTimersByTime(15 * 60 * 1000);
      expect(() =>
        limitAuthAttempts("test", "127.0.0.3", account, 4, 2)
      ).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
});
