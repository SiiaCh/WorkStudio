import { before, after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import bcrypt from "bcrypt";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { password, setBase, ok, error, register } from "./helpers.js";

assert.equal(process.env.NODE_ENV, "test");
assert.match(
  new URL(process.env.DATABASE_URL!).pathname,
  /^\/workstudio_test_[a-f0-9]{32}$/,
);

let server: ReturnType<typeof app.listen>;
let client: string, other: string, admin: string;

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  setBase("http://127.0.0.1:" + address.port + "/api");
  client = (await register("profile-owner@example.com")).token;
  other = (await register("profile-other@example.com")).token;
  await prisma.user.create({
    data: {
      name: "Profile administrator",
      email: "profile-admin@example.com",
      passwordHash: await bcrypt.hash(password, 10),
      role: "ADMINISTRATOR",
    },
  });
  admin = (
    await ok("/auth/login", {
      method: "POST",
      body: { email: "profile-admin@example.com", password },
    })
  ).accessToken;
});

after(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  await prisma.$disconnect();
});

describe("Own profile updates", { concurrency: false }, () => {
  test("profile editing persists name/phone, supports null and isolates account ownership", async () => {
    const account = await register("profile-edit@example.com", false);
    const original = (await ok("/auth/me", { token: account.token })).user;
    assert.equal(original.phone, null);
    const otherBefore = (await ok("/auth/me", { token: other })).user;
    const result = await ok("/auth/me", {
      token: account.token,
      method: "PATCH",
      body: { name: "  Ivan Petrenko  ", phone: "+380 50 000 00 00" },
    });
    assert.equal(result.user.id, account.id);
    assert.equal(result.user.name, "Ivan Petrenko");
    assert.equal(result.user.phone, "+380 50 000 00 00");
    for (const field of ["id", "email", "role", "emailVerifiedAt", "createdAt"])
      assert.equal(result.user[field], original[field]);
    for (const field of ["passwordHash", "sessions", "failedLoginAttempts"])
      assert.equal(field in result.user, false);
    assert.deepEqual(
      (await ok("/auth/me", { token: account.token })).user,
      result.user,
    );
    assert.deepEqual(
      (await ok("/auth/me", { token: other })).user,
      otherBefore,
    );
    const removed = await ok("/auth/me", {
      token: account.token,
      method: "PATCH",
      body: { name: "Ivan Petrenko", phone: null },
    });
    assert.equal(removed.user.phone, null);
    assert.equal(
      (await ok("/auth/me", { token: account.token })).user.phone,
      null,
    );
    assert.equal(
      (await prisma.user.findUniqueOrThrow({ where: { id: account.id } }))
        .phone,
      null,
    );
  });

  test("profile validation rejects missing, malformed and forbidden fields without partial writes", async () => {
    const before = (await ok("/auth/me", { token: client })).user;
    const valid = { name: "Ivan", phone: "+380 (50) 000-00-00" };

    const bodies = [
      {},
      { phone: null },
      { name: "Ivan" },
      { ...valid, name: "" },
      { ...valid, name: "   " },
      { ...valid, name: "x".repeat(101) },
      { ...valid, name: 3 },
      { ...valid, phone: "1234567" },
      { ...valid, phone: "1".repeat(21) },
      { ...valid, phone: "1234+5678" },
      { ...valid, phone: "abcdefgh" },
      { ...valid, phone: "--------" },
      { ...valid, phone: 12345678 },
      { ...valid, phone: "+380/500000000" },
    ];

    for (const field of [
      "id",
      "userId",
      "email",
      "role",
      "password",
      "passwordHash",
      "emailVerifiedAt",
      "createdAt",
    ])
      bodies.push({ ...valid, [field]: "forbidden" });

    for (const body of bodies)
      await error(
        "/auth/me",
        { token: client, method: "PATCH", body },
        400,
        "VALIDATION_ERROR",
      );

    assert.deepEqual((await ok("/auth/me", { token: client })).user, before);
    const adminBefore = (await ok("/auth/me", { token: admin })).user;
    const updated = await ok("/auth/me", {
      token: admin,
      method: "PATCH",
      body: { name: adminBefore.name, phone: "12345678" },
    });
    assert.equal(updated.user.role, "ADMINISTRATOR");
  });

  test("profile editing rejects missing, invalid, expired and revoked sessions", async () => {
    const body = { name: "Ivan", phone: null };
    for (const token of [undefined, "invalid"]) {
      await error(
        "/auth/me",
        { token, method: "PATCH", body },
        401,
        "UNAUTHENTICATED",
      );
    }

    const account = await register("profile-expiry@example.com");
    await prisma.session.updateMany({
      where: { userId: account.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await error(
      "/auth/me",
      { token: account.token, method: "PATCH", body },
      401,
      "UNAUTHENTICATED",
    );

    const login = await ok("/auth/login", {
      method: "POST",
      body: { email: "profile-expiry@example.com", password },
    });

    await ok("/auth/logout", {
      token: login.accessToken,
      method: "POST",
      body: {},
    });
    
    await error(
      "/auth/me",
      { token: login.accessToken, method: "PATCH", body },
      401,
      "UNAUTHENTICATED",
    );
  });
});