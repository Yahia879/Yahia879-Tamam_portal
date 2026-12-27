import { randomBytes, randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import type { Server } from "node:http";
import path from "node:path";
import { createTRPCClient, httpLink } from "@trpc/client";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { and, eq, inArray } from "drizzle-orm";
import express from "express";
import superjson from "superjson";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  auditLogs,
  employees,
  passwordResetTokens,
  userRoleAssignments,
  users,
} from "../../../drizzle/schema";
import { getDb } from "../../db";
import { createContext } from "../../_core/context";
import { router } from "../../_core/trpc";
import { authRouter } from "../../routers/auth";
import { usersRouter } from "../../routers/users";
import { createPasswordHash } from "./auth.password";
import { privateProofDirectory } from "./auth.proof-storage";
import { authFilesRouter } from "./auth.routes";

const mail = vi.hoisted(() =>
  vi.fn(async (_to: string, _subject: string, _message: string) => true)
);
vi.mock("../../routers/notifications", () => ({ sendEmailNotification: mail }));
vi.mock("../../_core/runtime-log", async importOriginal => ({
  ...(await importOriginal<typeof import("../../_core/runtime-log")>()),
  recordServerLog: vi.fn(),
}));

const fixtureUrl = process.env.AUTH_INTEGRATION_DB_URL;
const fixtureId = randomUUID().slice(0, 8);
const address = (name: string) => `${name}-${fixtureId}@example.test`;
const staffEmail = address("staff");
const adminEmail = address("admin");
const requesterEmail = address("requester");
const secondEmail = address("second");
const duplicateEmail = address("duplicate");
const raceEmail = address("race");
const password = "synthetic fixture password";
const pdfContents = "%PDF-1.4\n% synthetic fixture\n";
const proof = Buffer.from(pdfContents).toString("base64");
const phone = (suffix: number) =>
  `05${Number.parseInt(fixtureId.slice(0, 5), 16).toString().padStart(7, "0")}${suffix}`;
const testRouter = router({ auth: authRouter, users: usersRouter });

describe.skipIf(!fixtureUrl)("authentication over Express and MySQL", () => {
  let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
  let server: Server;
  let origin: string;

  function browser() {
    let cookie = "";
    let setCookie = "";
    const api = createTRPCClient<typeof testRouter>({
      links: [
        httpLink({
          url: `${origin}/api/trpc`,
          transformer: superjson,
          async fetch(url, options) {
            const headers = new Headers(options?.headers);
            if (cookie) headers.set("cookie", cookie);
            const response = await fetch(url, { ...options, headers });
            const header = response.headers.get("set-cookie");
            if (header) {
              setCookie = header;
              cookie = header.split(";")[0];
            }
            return response;
          },
        }),
      ],
    });
    return {
      api,
      get cookieHeader() {
        return setCookie;
      },
      get: (url: string) =>
        fetch(origin + url, { headers: cookie ? { cookie } : undefined }),
    };
  }

  beforeAll(async () => {
    const target = new URL(fixtureUrl!);
    if (
      target.hostname !== "127.0.0.1" ||
      target.pathname !== "/tamam_auth_fixture"
    ) {
      throw new Error(
        "AUTH_INTEGRATION_DB_URL must target the disposable loopback tamam_auth_fixture database."
      );
    }
    vi.stubEnv("DATABASE_URL", fixtureUrl);
    vi.stubEnv("JWT_SECRET", randomBytes(32).toString("hex"));
    db = (await getDb())!;
    await db.insert(users).values({
      email: adminEmail,
      name: "Fixture Admin",
      role: "super_admin",
      status: "active",
      passwordHash: await createPasswordHash(password),
    });
    const app = express();
    app.use(express.json({ limit: "50mb" }));
    app.use("/api", authFilesRouter);
    app.use(
      "/api/trpc",
      createExpressMiddleware({ router: testRouter, createContext })
    );
    await new Promise<void>(resolve => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    const binding = server.address();
    if (!binding || typeof binding === "string")
      throw new Error("Unable to start Express fixture");
    origin = `http://127.0.0.1:${binding.port}`;
  });

  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve()))
      );
    if (db) {
      const accounts = await db
        .select({ id: users.id, proofDocument: users.proofDocument })
        .from(users)
        .where(
          inArray(users.email, [
            adminEmail,
            staffEmail,
            requesterEmail,
            secondEmail,
            duplicateEmail,
            raceEmail,
          ])
        );
      for (const account of accounts) {
        if (account.proofDocument)
          await unlink(
            path.join(
              privateProofDirectory(),
              path.basename(account.proofDocument)
            )
          );
      }
      const ids = accounts.map(account => account.id);
      if (ids.length) {
        await db.delete(auditLogs).where(inArray(auditLogs.userId, ids));
        await db
          .delete(auditLogs)
          .where(
            and(
              eq(auditLogs.entityType, "user"),
              inArray(auditLogs.entityId, ids)
            )
          );
        await db
          .delete(userRoleAssignments)
          .where(inArray(userRoleAssignments.userId, ids));
        await db
          .delete(passwordResetTokens)
          .where(inArray(passwordResetTokens.userId, ids));
        await db.delete(employees).where(inArray(employees.userId, ids));
        await db.delete(users).where(inArray(users.id, ids));
      }
    }
    vi.unstubAllEnvs();
  });

  it("validates proof, handles duplicates, signs in for review, and isolates private documents", async () => {
    const requester = browser();
    const input = {
      email: requesterEmail,
      password,
      name: "Synthetic Requester",
      phone: phone(1),
      requesterType: "imam" as const,
      proof,
    };
    await expect(
      requester.api.auth.register.mutate({ ...input, proof: "aGVsbG8=" })
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    const registrations = await Promise.allSettled([
      requester.api.auth.register.mutate(input),
      requester.api.auth.register.mutate({ ...input, email: raceEmail }),
    ]);
    expect(
      registrations.filter(result => result.status === "fulfilled")
    ).toHaveLength(1);
    expect(
      registrations.find(result => result.status === "rejected")
    ).toMatchObject({ reason: { data: { code: "CONFLICT" } } });
    const signedIn = await requester.api.auth.login.mutate({
      portal: "requester",
      phone: input.phone,
      password,
    });
    expect(signedIn.user.status).toBe("pending");
    expect(requester.cookieHeader).toMatch(/HttpOnly; SameSite=Lax/i);
    const profile = await requester.api.auth.me.query();
    expect(profile).toMatchObject({
      role: "service_requester",
      status: "pending",
    });
    expect(profile).not.toHaveProperty("passwordHash");
    const document = profile!.proofDocument!;
    expect((await browser().get(document)).status).toBe(401);
    const ownProof = await requester.get(document);
    expect(ownProof.status).toBe(200);
    expect(ownProof.headers.get("cache-control")).toBe("private, no-store");
    expect(await ownProof.text()).toBe(pdfContents);
    await expect(
      requester.api.auth.login.mutate({
        portal: "staff",
        email: signedIn.user.email,
        password,
      })
    ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
    await expect(
      requester.api.users.create.mutate({
        name: "Unauthorized",
        email: duplicateEmail,
        role: "financial",
        password,
      })
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    const second = browser();
    await second.api.auth.register.mutate({
      ...input,
      email: secondEmail,
      requesterType: "muezzin",
      phone: phone(2),
    });
    await second.api.auth.login.mutate({
      portal: "requester",
      phone: phone(2),
      password,
    });
    expect((await second.get(document)).status).toBe(404);
    await db
      .update(users)
      .set({ status: "blocked" })
      .where(eq(users.id, signedIn.user.id));
    await expect(requester.api.auth.me.query()).resolves.toBeNull();
  });

  it("restricts staff creation to authorized users and signs staff in with a password", async () => {
    const admin = browser();
    const guest = browser();
    const staffInput = {
      name: "Synthetic Staff",
      email: staffEmail,
      phone: phone(2),
      role: "financial",
      password,
    };
    await expect(
      guest.api.users.create.mutate(staffInput)
    ).rejects.toMatchObject({
      data: { code: "UNAUTHORIZED" },
    });
    await admin.api.auth.login.mutate({
      portal: "staff",
      email: adminEmail,
      password,
    });
    await expect(
      admin.api.users.create.mutate(staffInput)
    ).resolves.toMatchObject({ success: true });
    const removedRoute = await fetch(origin + "/api/trpc/auth.registerStaff", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { email: staffEmail, password } }),
    });
    expect(removedRoute.status).toBe(404);
    await expect(
      guest.api.auth.login.mutate({
        portal: "staff",
        email: staffEmail,
        password,
      })
    ).resolves.toMatchObject({ user: { role: "financial", status: "active" } });
    const requesterPortal = browser();
    await expect(
      requesterPortal.api.auth.login.mutate({
        portal: "requester",
        phone: phone(2),
        password,
      })
    ).resolves.toMatchObject({ user: { role: "service_requester" } });
    const [otherRequester] = await db
      .select({ proofDocument: users.proofDocument })
      .from(users)
      .where(eq(users.email, secondEmail));
    expect((await guest.get(otherRequester.proofDocument!)).status).toBe(404);
  });

  it("resets a password only once and invalidates the existing local session", async () => {
    const staff = browser();
    const guest = browser();
    await staff.api.auth.login.mutate({
      portal: "staff",
      email: staffEmail,
      password,
    });
    const requested = await guest.api.auth.requestPasswordReset.mutate({
      email: staffEmail,
    });
    expect(
      await guest.api.auth.requestPasswordReset.mutate({
        email: address("absent"),
      })
    ).toEqual(requested);
    expect(mail).toHaveBeenCalledWith(
      staffEmail,
      expect.any(String),
      expect.any(String)
    );
    const code = mail.mock.calls.at(-1)![2].match(/\b\d{4}\b/)![0];
    await expect(
      guest.api.auth.verifyResetCode.mutate({ email: staffEmail, code })
    ).resolves.toEqual({ success: true });
    const input = {
      email: staffEmail,
      code,
      newPassword: "replacement fixture password",
    };
    await expect(
      guest.api.auth.resetPasswordWithCode.mutate(input)
    ).resolves.toMatchObject({ success: true });
    await expect(
      guest.api.auth.resetPasswordWithCode.mutate(input)
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
    await expect(staff.api.auth.me.query()).resolves.toBeNull();
    await expect(
      staff.api.auth.login.mutate({
        portal: "staff",
        email: staffEmail,
        password,
      })
    ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
    await expect(
      staff.api.auth.login.mutate({
        portal: "staff",
        email: staffEmail,
        password: input.newPassword,
      })
    ).resolves.toMatchObject({ success: true });
  });
});
