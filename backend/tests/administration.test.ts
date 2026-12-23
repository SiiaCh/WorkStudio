import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import bcrypt from "bcrypt";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { facility, localParts, localInstant } from "../src/config/facility.js";
import { validateAdminEditInterval } from "../src/services/bookings.js";

import {
  password,
  setBase,
  register,
  ok,
  error,
  request,
  pay,
} from "./helpers.js";

assert.equal(process.env.NODE_ENV, "test");

assert.match(
  new URL(process.env.DATABASE_URL!).pathname,
  /^\/workstudio_test_[a-f0-9]{32}$/,
);

let server: ReturnType<typeof app.listen>,
  admin: string,
  client: string,
  other: string,
  ownerId: string,
  otherId: string,
  unverifiedId: string;

let n = 0;
const opts = (method: string, body: unknown, key = randomUUID()) => ({
  token: admin,
  method,
  body,
  key,
});

async function catalog() {
  const workspace = await prisma.workspace.create({
    data: {
      name: "Admin desk " + ++n,
      type: "Desk",
      location: "Hall",
      description: "Isolated fixture",
    },
  });
  const tariff = await prisma.tariff.create({
    data: { name: "Admin tariff " + n, price: "150.00" },
  });
  return { workspace, tariff };
}

const date = "2040-01-16";

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const a = server.address();
  assert(a && typeof a !== "string");
  setBase("http://127.0.0.1:" + a.port + "/api");
  await prisma.user.create({
    data: {
      name: "Administration tester",
      email: "administration@example.com",
      passwordHash: await bcrypt.hash(password, 10),
      role: "ADMINISTRATOR",
    },
  });

  admin = (
    await ok("/auth/login", {
      method: "POST",
      body: { email: "administration@example.com", password },
    })
  ).accessToken;
  ({ token: client, id: ownerId } = await register("admin-client@example.com"));
  ({ token: other, id: otherId } = await register("admin-other@example.com"));
  unverifiedId = (await register("admin-unverified@example.com", false)).id;
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((e) => (e ? reject(e) : resolve())),
  );
  await prisma.$disconnect();
});

test("administrator booking reads expose safe client data; create/edit preserves amounts and excludes self", async () => {
  const { workspace, tariff } = await catalog();
  const body = {
    workspaceId: workspace.id,
    tariffId: tariff.id,
    userId: unverifiedId,
    date,
    startTime: "10:00",
    endTime: "11:00",
    confirm: true,
  };

  const created = (await ok("/admin/bookings", opts("POST", body), 201))
    .booking;
  assert.equal(created.status, "PENDING_PAYMENT");
  const details = (await ok("/admin/bookings/" + created.id, { token: admin }))
    .booking;
  assert.equal(details.client.id, unverifiedId);
  assert.equal(details.payment, null);
  assert.equal("passwordHash" in details.client, false);
  const edited = (
    await ok(
      "/admin/bookings/" + created.id,
      opts("PATCH", {
        workspaceId: workspace.id,
        date,
        startTime: "10:00",
        endTime: "12:00",
        version: 1,
        confirm: true,
      }),
    )
  ).booking;

  assert.equal(edited.amount, created.amount);
  assert.equal(edited.paymentDeadline, created.paymentDeadline);
  await error("/admin/bookings/" + created.id, { token: client }, 403);
  await error("/bookings/" + created.id, { token: other }, 404);

  const list = await ok(
    "/admin/bookings?userId=" + unverifiedId + "&pageSize=1",
    { token: admin },
  );
  assert.equal(list.bookings[0].client.id, unverifiedId);
});

test("ongoing confirmed edit matrix keeps the original start and requires a future end", () => {
  const now = new Date("2040-01-16T09:30:00Z"),
    before = {
      status: "CONFIRMED" as const,
      startsAt: new Date("2040-01-16T08:00:00Z"),
    };
  assert.doesNotThrow(() =>
    validateAdminEditInterval(
      before,
      { startsAt: before.startsAt, endsAt: new Date("2040-01-16T11:00:00Z") },
      now,
    ),
  );
  assert.throws(
    () =>
      validateAdminEditInterval(
        before,
        {
          startsAt: new Date("2040-01-16T08:30:00Z"),
          endsAt: new Date("2040-01-16T11:00:00Z"),
        },
        now,
      ),
    /only workspace or end time/,
  );
  assert.throws(
    () =>
      validateAdminEditInterval(
        before,
        { startsAt: before.startsAt, endsAt: now },
        now,
      ),
    /end in the future/,
  );
});

test("client directory, complete owned history, privacy and confirmed blocking workflow", async () => {
  await error("/admin/clients", {}, 401);
  await error("/admin/clients", { token: client }, 403);
  const directory = await ok("/admin/clients?search=admin-client&pageSize=1", {
    token: admin,
  });

  assert.equal(directory.total, 1);
  assert.equal(directory.clients[0].id, ownerId);
  assert.equal("passwordHash" in directory.clients[0], false);
  const { workspace, tariff } = await catalog();
  const booking = (
    await ok(
      "/admin/bookings",
      opts("POST", {
        userId: ownerId,
        workspaceId: workspace.id,
        tariffId: tariff.id,
        date,
        startTime: "08:00",
        endTime: "09:00",
        confirm: true,
      }),
      201,
    )
  ).booking;

  const unpaid = (
    await ok(
      "/admin/bookings",
      opts("POST", {
        userId: ownerId,
        workspaceId: workspace.id,
        tariffId: tariff.id,
        date,
        startTime: "10:00",
        endTime: "11:00",
        confirm: true,
      }),
      201,
    )
  ).booking;

  const path = "/admin/clients/" + ownerId + "/status";

  await error(
    path,
    opts("PATCH", { accountStatus: "BLOCKED", version: 1 }),
    409,
    "CLIENT_HAS_ACTIVE_BOOKINGS",
  );

  const blocked = await ok(
    path,
    opts("PATCH", { accountStatus: "BLOCKED", version: 1, confirm: true }),
  );

  assert.equal(blocked.client.accountStatus, "BLOCKED");
  await error(
    "/bookings",
    {
      token: client,
      method: "POST",
      body: {
        workspaceId: workspace.id,
        tariffId: tariff.id,
        date,
        startTime: "12:00",
        endTime: "13:00",
        confirm: true,
      },
    },
    403,
    "CLIENT_BLOCKED",
  );

  assert.equal(
    (
      await request("/bookings/" + unpaid.id + "/payments/liqpay", {
        token: client,
        method: "POST",
        key: randomUUID(),
        body: {},
      })
    ).status,
    200,
  );

  assert.equal((await pay(client, booking.id)).status, 200); // Existing obligations remain payable
  assert(
    (
      await ok("/admin/clients/" + ownerId + "/bookings", { token: admin })
    ).bookings.some((b: any) => b.id === booking.id),
  );
  assert.equal(
    (await ok("/admin/clients/" + ownerId, { token: admin }))
      .totalSuccessfullyPaid,
    "150.00",
  );
  assert.equal(
    (await ok("/admin/clients/" + ownerId + "/payments", { token: admin }))
      .payments[0].amount,
    "150.00",
  );
  await ok(path, opts("PATCH", { accountStatus: "ACTIVE", version: 2 }));
});

test("room creation validation, initial free schedule, concurrent conflicts, editing and audit idempotency", async () => {
  const path = "/admin/meeting-rooms";
  await error(path, { token: client }, 403);
  await error(path, opts("POST", { name: "" }), 400);
  await error(path, opts("POST", { name: "Room", capacity: 10 }), 400);
  const key = randomUUID(),
    room = (await ok(path, opts("POST", { name: "Meeting room A" }, key), 201))
      .room;
  assert.deepEqual(
    (await ok(path, opts("POST", { name: "Meeting room A" }, key), 201)).room,
    room,
  );

  const schedule = path + "/" + room.id + "/schedule?date=" + date;
  assert.deepEqual(
    (await ok(schedule, { token: admin })).days[0].availableRanges.map(
      (r: any) => [r.startTime, r.endTime],
    ),
    [["08:00", "22:00"]],
  );

  const body = {
    roomId: room.id,
    date,
    startTime: "10:00",
    endTime: "11:30",
    organizer: "Organizer",
    topic: "Team meeting",
    confirm: true,
  };

  const results = await Promise.all([
    request("/admin/meeting-room-bookings", opts("POST", body)),
    request("/admin/meeting-room-bookings", opts("POST", body)),
  ]);

  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const b = results.find((r) => r.status === 201)!.body.data.booking;

  await ok(
    "/admin/meeting-room-bookings/" + b.id,
    opts("PATCH", { ...body, version: 1 }),
  );

  await ok(
    "/admin/meeting-room-bookings",
    opts("POST", { ...body, startTime: "11:30", endTime: "12:00" }),
    201,
  );

  await error(
    "/admin/meeting-room-bookings",
    opts("POST", { ...body, startTime: "07:00", endTime: "08:00" }),
    400,
  );

  assert.equal(
    (await ok(schedule, { token: admin })).days[0].bookings.length,
    2,
  );

  await error(
    "/admin/meeting-room-bookings/" + b.id,
    opts("PATCH", { ...body, endTime: "12:00", version: 2 }),
    409,
    "ROOM_BOOKING_CONFLICT",
  );

  assert.equal(
    (await prisma.meetingRoomBooking.findUniqueOrThrow({ where: { id: b.id } }))
      .version,
    2,
  );

  const day = facility.openingHours.WED;
  facility.openingHours.WED = null;

  try {
    const closed = await ok(
      path + "/" + room.id + "/schedule?date=2040-01-18",
      { token: admin },
    );
    assert.deepEqual(closed.days[0].availableRanges, []);
  } finally {
    facility.openingHours.WED = day;
  }
  assert.equal(await prisma.auditLog.count({ where: { resourceId: b.id } }), 2);
});

test("statistics use qualified booking minutes, payment confirmation dates, distinct clients and safe empty periods", async () => {
  const a = await catalog(),
    b = await catalog();

  for (const [data, userId, token, startTime, endTime] of [
    [a, ownerId, client, "08:00", "10:00"],
    [b, otherId, other, "09:00", "11:00"],
  ] as const) {
    const booking = (
      await ok(
        "/admin/bookings",
        opts("POST", {
          userId,
          workspaceId: data.workspace.id,
          tariffId: data.tariff.id,
          date: "2041-01-16",
          startTime,
          endTime,
          confirm: true,
        }),
        201,
      )
    ).booking;
    assert.equal((await pay(token, booking.id)).status, 200);
  }

  await error(
    "/admin/statistics?fromDate=2041-01-17&toDate=2041-01-16",
    { token: admin },
    400,
  );

  await error(
    "/admin/statistics?fromDate=2041-01-16&toDate=2041-01-16",
    { token: client },
    403,
  );

  const stats = await ok(
    "/admin/statistics?fromDate=2041-01-16&toDate=2041-01-16",
    { token: admin },
  );

  assert.equal(stats.totalBookings, 2);
  assert.equal(stats.bookedMinutes, 240);
  assert.equal(stats.activeClients, 2);
  assert.equal(stats.revenue, "0.00");
  assert.deepEqual(stats.peakHours, [{ hour: "09:00", count: 2 }]);

  assert.equal(
    stats.capacityMinutes,
    (await prisma.workspace.count({ where: { deletedAt: null } })) * 840,
  );

  const partial = await prisma.workspace.create({
    data: {
      name: "Partial lifetime",
      type: "DESK",
      location: "Test",
      description: "Test",
      createdAt: localInstant("2041-01-16", "09:00"),
      deletedAt: localInstant("2041-01-16", "10:30"),
    },
  });

  const partialStats = await ok(
    "/admin/statistics?fromDate=2041-01-16&toDate=2041-01-16",
    { token: admin },
  );

  assert.equal(partialStats.capacityMinutes, stats.capacityMinutes + 90);
  await prisma.workspace.delete({ where: { id: partial.id } });
  const today = localParts(new Date()).date;
  const paid = await ok(
    "/admin/statistics?fromDate=" + today + "&toDate=" + today,
    { token: admin },
  );

  assert.equal(paid.revenue, "750.00");
  const count = await prisma.workspace.count({ where: { deletedAt: null } });
  assert.equal(stats.peakOccupancyRate, Number(((2 / count) * 100).toFixed(2)));

  const weekday = (["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const)[
    new Date("2041-01-16T12:00:00Z").getUTCDay()
  ]!;

  const previousHours = facility.openingHours[weekday];
  facility.openingHours[weekday] = { open: "08:00", close: "08:30" };

  try {
    const historical = await ok(
      "/admin/statistics?fromDate=2041-01-16&toDate=2041-01-16",
      { token: admin },
    );
    assert.equal(historical.bookedMinutes, 30);
    assert.equal(historical.peakOccupancyRate, stats.peakOccupancyRate);
  } finally {
    facility.openingHours[weekday] = previousHours;
  }

  const cancelled = await prisma.booking.findFirstOrThrow({
    where: {
      workspaceId: b.workspace.id,
      startsAt: { gte: localInstant("2041-01-16", "00:00") },
    },
  });

  await ok(
    "/admin/bookings/" + cancelled.id + "/cancel",
    opts("POST", { version: cancelled.version, confirm: true }),
  );

  const extra = await catalog();
  await ok(
    "/admin/workspaces/" + extra.workspace.id + "/occupancies",
    opts("POST", { date: "2041-01-16", startTime: "12:00", endTime: "13:30" }),
    201,
  );

  await ok(
    "/admin/bookings",
    opts("POST", {
      userId: ownerId,
      workspaceId: extra.workspace.id,
      tariffId: extra.tariff.id,
      date: "2041-01-16",
      startTime: "14:00",
      endTime: "15:00",
      confirm: true,
    }),
    201,
  );

  const filtered = await ok(
    "/admin/statistics?fromDate=2041-01-16&toDate=2041-01-16",
    { token: admin },
  );

  assert.equal(filtered.totalBookings, 1);
  assert.equal(filtered.bookedMinutes, 120);
  assert.equal(filtered.activeClients, 1);
  assert.equal(filtered.bookingCountsByStatus.CANCELLED, 1);
  assert.equal(filtered.bookingCountsByStatus.PENDING_PAYMENT, 1);
  assert.equal(
    (
      await ok("/admin/statistics?fromDate=" + today + "&toDate=" + today, {
        token: admin,
      })
    ).revenue,
    "750.00",
  );

  const payment = await prisma.payment.findFirstOrThrow({
    where: { bookingId: cancelled.id, status: "SUCCEEDED" },
  });

  await prisma.paymentCallback.create({
    data: {
      paymentId: payment.id,
      payloadHash: "a".repeat(64),
      providerStatus: "review fixture",
      providerPaymentId: "isolated-review",
      disposition: "REQUIRES_REVIEW",
    },
  });

  assert.equal(
    (
      await ok("/admin/statistics?fromDate=" + today + "&toDate=" + today, {
        token: admin,
      })
    ).revenue,
    "450.00",
  );

  const empty = await ok(
    "/admin/statistics?fromDate=2000-01-01&toDate=2000-01-01",
    { token: admin },
  );
  assert.equal(empty.occupancyRate, 0);
  assert.equal(empty.peakOccupancyRate, 0);
  assert.deepEqual(empty.peakHours, []);
});

test("map placement rejects restricted footprints, floor moves and concurrent overlap atomically", async () => {
  const body = {
    name: "Placed",
    type: "Desk",
    location: "Hall",
    description: "Isolated placement",
  };
  await error(
    "/admin/workspaces",
    opts("POST", { ...body, mapPosition: { x: 0.73, y: 0.5 }, mapFloor: "1" }),
    409,
    "INVALID_MAP_PLACEMENT",
  );
  await error(
    "/admin/workspaces",
    opts("POST", { ...body, mapPosition: { x: 0.9, y: 0.2 }, mapFloor: "2" }),
    409,
    "INVALID_MAP_PLACEMENT",
  );

  const created = await Promise.all([
    request(
      "/admin/workspaces",
      opts("POST", {
        ...body,
        name: "Map A",
        mapPosition: { x: 0.3, y: 0.3 },
        mapFloor: "1",
      }),
    ),
    request(
      "/admin/workspaces",
      opts("POST", {
        ...body,
        name: "Map B",
        mapPosition: { x: 0.35, y: 0.3 },
        mapFloor: "1",
      }),
    ),
  ]);

  assert.deepEqual(created.map((r) => r.status).sort(), [201, 409]);
  const w = created.find((r) => r.status === 201)!.body.data.workspace;
  await error(
    "/admin/workspaces/" + w.id,
    opts("PATCH", {
      version: w.version,
      mapPosition: { x: 0.05, y: 0.3 },
      mapFloor: "1",
    }),
    409,
    "INVALID_MAP_PLACEMENT",
  );

  assert.deepEqual(
    (await ok("/workspaces/" + w.id)).workspace.mapPosition,
    w.mapPosition,
  );

  const other = (
    await ok(
      "/admin/workspaces",
      opts("POST", {
        ...body,
        name: "Map floor 2",
        mapPosition: w.mapPosition,
        mapFloor: "2",
      }),
      201,
    )
  ).workspace;

  await error(
    "/admin/workspaces/" + other.id,
    opts("PATCH", { version: other.version, mapFloor: "1" }),
    409,
    "INVALID_MAP_PLACEMENT",
  );

  await error(
    "/admin/workspaces",
    { token: client, method: "POST", body },
    403,
  );

  await ok(
    "/admin/workspaces/" + w.id,
    opts("PATCH", { version: w.version, mapPosition: null }),
  );
});

test("legacy floors stay unconfirmed until explicit PATCH and mapFloor validation remains strict", async () => {
  const legacy = await prisma.workspace.create({
    data: {
      name: "Legacy unconfirmed desk",
      type: "Desk",
      location: "Hall",
      description: "Isolated legacy fixture",
      mapX: 0.52,
      mapY: 0.4,
    },
  });

  const body = {
    name: "Floor-aware desk",
    type: "Desk",
    location: "Hall",
    description: "Isolated placement",
    mapPosition: { x: 0.52, y: 0.4 },
  };

  await error(
    "/admin/workspaces",
    opts("POST", { ...body, mapFloor: "1" }),
    409,
    "INVALID_MAP_PLACEMENT",
  );

  const floorTwo = (
    await ok("/admin/workspaces", opts("POST", { ...body, mapFloor: "2" }), 201)
  ).workspace;
  assert.equal(
    (await prisma.workspace.findUniqueOrThrow({ where: { id: legacy.id } }))
      .mapFloor,
    null,
  );

  const unchanged = (
    await ok(
      "/admin/workspaces/" + floorTwo.id,
      opts("PATCH", {
        version: floorTwo.version,
        mapPosition: body.mapPosition,
        mapFloor: "2",
      }),
    )
  ).workspace;

  assert.equal(unchanged.mapFloor, "2");
  assert.deepEqual(unchanged.mapPosition, body.mapPosition);

  await error(
    "/admin/workspaces",
    opts("POST", {
      ...body,
      name: "Partial overlap floor two",
      mapPosition: { x: 0.6, y: 0.4 },
      mapFloor: "2",
    }),
    409,
    "INVALID_MAP_PLACEMENT",
  );

  await error(
    "/admin/workspaces/" + floorTwo.id,
    opts("PATCH", { version: unchanged.version, mapFloor: "3" }),
    400,
    "VALIDATION_ERROR",
  );

  await error(
    "/admin/workspaces/" + floorTwo.id,
    opts("PATCH", {
      version: unchanged.version,
      mapFloor: "2",
      unexpected: true,
    }),
    400,
    "VALIDATION_ERROR",
  );

  const stillUnconfirmed = (
    await ok(
      "/admin/workspaces/" + legacy.id,
      opts("PATCH", { version: legacy.version, mapPosition: body.mapPosition }),
    )
  ).workspace;
  
  assert.equal(stillUnconfirmed.mapFloor, null);
  const confirmed = (
    await ok(
      "/admin/workspaces/" + legacy.id,
      opts("PATCH", { version: stillUnconfirmed.version, mapFloor: "1" }),
    )
  ).workspace;
  assert.equal(confirmed.mapFloor, "1");
  assert.deepEqual(confirmed.mapPosition, body.mapPosition);
});
