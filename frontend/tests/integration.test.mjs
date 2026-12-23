const hasSource = (source, fragment) =>
  source.replace(/[\s()]/g, "").includes(fragment.replace(/[\s()]/g, ""));
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

function storage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

Object.defineProperty(globalThis, "localStorage", {
  value: storage(),
  configurable: true,
});

async function load(file) {
  const code = ts.transpileModule(
    fs.readFileSync(
      new URL("../src/services/" + file, import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    },
  ).outputText;
  return import(
    "data:text/javascript;base64," + Buffer.from(code).toString("base64")
  );
}

const { createApiClient } = await load("api.ts");
const { mapTariff, tariffPayload } = await load("tariffs.ts");
const { facilityNow } = await load("facility.ts");
const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

test("tariff responses without unit map and create/update use supported fields only", async () => {
  const t = mapTariff({
    id: "standard",
    name: "Standard",
    price: "150.00",
    version: 2,
  });
  assert.equal(t.price, 150);
  assert.deepEqual(
    tariffPayload({ ...t, unit: "HOUR", description: "unsupported" }),
    { name: "Standard", price: 150 },
  );
  const c = createApiClient(
    "https://api.example/api",
    storage(),
    async (url, options) => {
      assert.equal(url, "https://api.example/api/admin/tariffs");
      assert.deepEqual(JSON.parse(options.body), {
        name: "Standard",
        price: 150,
      });
      return json(201, { data: { tariff: t } });
    },
    () => {},
  );
  assert.equal(
    (
      await c.apiRequest("/admin/tariffs", {
        method: "POST",
        body: JSON.stringify(tariffPayload(t)),
      })
    ).tariff.name,
    "Standard",
  );
});

test("login envelope, persisted token restoration, admin listing and logout", async () => {
  const saved = storage();
  let next = 0;
  const fake = async (url, options) => {
    next++;
    if (next === 1) {
      assert.ok(url.endsWith("/auth/login"));
      return json(200, {
        data: { accessToken: "test-token", user: { role: "ADMINISTRATOR" } },
      });
    }
    assert.equal(options.headers.get("Authorization"), "Bearer test-token");
    if (next === 2)
      return json(200, {
        data: {
          tariffs: [{ id: "1", name: "Standard", price: "150.00", version: 1 }],
        },
      });
    assert.ok(url.endsWith("/auth/logout"));
    return json(200, { data: { message: "Signed out" } });
  };
  const c = createApiClient("https://api.example/api", saved, fake, () => {});
  const login = await c.apiRequest("/auth/login", {
    method: "POST",
    body: "{}",
  });
  c.setAccessToken(login.accessToken);
  const restored = createApiClient(
    "https://api.example/api",
    saved,
    fake,
    () => {},
  );
  assert.equal(
    (await restored.apiRequest("/admin/tariffs")).tariffs.map(mapTariff).length,
    1,
  );
  await restored.apiRequest("/auth/logout", { method: "POST", body: "{}" });
  restored.setAccessToken(null);
  assert.equal(saved.getItem("ws-access-token"), null);
});

test("protected 401 clears session once and identifies endpoint without exposing token", async () => {
  let expired = 0;
  const saved = storage();
  saved.setItem("ws-access-token", "private-test-token");
  const c = createApiClient(
    "",
    saved,
    async () =>
      json(401, {
        error: { code: "UNAUTHENTICATED", message: "Sign in again" },
      }),
    () => expired++,
  );
  await assert.rejects(
    c.apiRequest("/admin/tariffs"),
    (e) =>
      e.status === 401 &&
      e.path === "/admin/tariffs" &&
      !e.message.includes("private-test-token"),
  );
  assert.equal(c.getAccessToken(), null);
  assert.equal(expired, 1);
});

test("403, failed login and network failure do not destroy an active session", async () => {
  for (const scenario of ["forbidden", "login", "network"]) {
    let expired = 0;
    const c = createApiClient(
      "",
      storage(),
      async () => {
        if (scenario === "network") throw Error("Offline");
        return json(scenario === "login" ? 401 : 403, {
          error: { message: "Denied" },
        });
      },
      () => expired++,
    );
    c.setAccessToken("active-token");
    await assert.rejects(
      c.apiRequest(scenario === "login" ? "/auth/login" : "/admin/tariffs"),
    );
    assert.equal(c.getAccessToken(), "active-token");
    assert.equal(expired, 0);
  }
});

test("stale 401 never invalidates a newly established session; stale success is discarded", async () => {
  for (const status of [200, 401]) {
    let finish;
    let expired = 0;
    const c = createApiClient(
      "",
      storage(),
      () => new Promise((r) => (finish = r)),
      () => expired++,
    );
    c.setAccessToken("old-token");
    const pending = c.apiRequest("/auth/me");
    c.setAccessToken("new-token");
    finish(json(status, { data: { user: { id: "old-user" } } }));
    await assert.rejects(pending);
    assert.equal(c.getAccessToken(), "new-token");
    assert.equal(expired, 0);
  }
});

test("validation errors retain field details and malformed stored tokens are not sent", async () => {
  const saved = storage();
  saved.setItem("ws-access-token", "undefined");
  const c = createApiClient(
    "",
    saved,
    async (url, o) => {
      assert.equal(o.headers.get("Authorization"), null);
      return json(400, {
        error: {
          message: "Check the submitted fields.",
          details: [{ field: "price", message: "Price must be positive." }],
        },
      });
    },
    () => {},
  );
  await assert.rejects(
    c.apiRequest("/admin/tariffs", { method: "POST", body: "{}" }),
    /price: Price must be positive/,
  );
});

test("facility date uses Kyiv rather than browser timezone and follows DST", () => {
  assert.deepEqual(facilityNow(new Date("2027-01-01T22:30:00Z")), {
    date: "2027-01-02",
    time: "00:30",
  });
  assert.equal(facilityNow(new Date("2027-06-01T06:00:00Z")).time, "09:00");
});

const { occupancyState, occupancyLabel } = await load("occupancy.ts");

test("occupancy is scheduled before start, active at start and ended at end or cancellation", () => {
  const o = {
    id: "o",
    startsAt: "2027-01-15T08:00:00Z",
    endsAt: "2027-01-15T09:30:00Z",
  };
  assert.equal(
    occupancyState(o, Date.parse("2027-01-15T07:59:59Z")),
    "scheduled",
  );
  assert.equal(occupancyState(o, Date.parse(o.startsAt)), "active");
  assert.equal(occupancyState(o, Date.parse(o.endsAt)), "ended");
  assert.equal(
    occupancyState({ ...o, cancelledAt: o.startsAt }, Date.parse(o.startsAt)),
    "ended",
  );
  const reloaded = JSON.parse(JSON.stringify(o));
  assert.equal(
    occupancyState(reloaded, Date.parse("2027-01-15T07:00:00Z")),
    "scheduled",
  );
});

test("occupancy cards format Kyiv date, time and duration including DST", () => {
  const label = occupancyLabel({
    id: "o",
    startsAt: "2027-01-15T08:00:00Z",
    endsAt: "2027-01-15T09:30:00Z",
  });
  assert.equal(label.time, "10:00 - 11:30");
  assert.equal(label.duration.trim(), "1h 30m");
  assert.match(label.date, /15 Jan 2027/);
  assert.equal(
    occupancyLabel({
      id: "s",
      startsAt: "2027-06-15T07:00:00Z",
      endsAt: "2027-06-15T08:00:00Z",
    }).time,
    "10:00 - 11:00",
  );
});

const { ADMIN_SECTIONS, requireAdministrator } = await load("adminAccess.ts");
test("administrator sections have six distinct routes and no client destinations", () => {
  assert.deepEqual(
    ADMIN_SECTIONS.map((s) => s.path),
    [
      "/workspaces",
      "/bookings",
      "/clients",
      "/meeting-rooms",
      "/map",
      "/tariffs",
    ],
  );
  assert.equal(new Set(ADMIN_SECTIONS.map((s) => s.id)).size, 6);
});

test("administrator access rejects client and unknown roles on login and restoration", () => {
  assert.doesNotThrow(() => requireAdministrator({ role: "ADMINISTRATOR" }));
  for (const role of ["CLIENT", "", "admin"])
    assert.throws(
      () => requireAdministrator({ role }),
      /Access denied.*administrators only/,
    );
});

test("login and restored sessions retain Bearer authentication and enforce administrator role", async () => {
  for (const role of ["ADMINISTRATOR", "CLIENT"]) {
    const c = createApiClient(
      "https://api.example/api",
      storage(),
      async (url, options) => {
        if (url.endsWith("/auth/login"))
          return json(200, {
            data: { accessToken: "fixture-token", user: { role } },
          });
        assert.equal(
          options.headers.get("Authorization"),
          "Bearer fixture-token",
        );
        if (url.endsWith("/auth/me"))
          return json(200, { data: { user: { role } } });
        assert.ok(url.endsWith("/auth/logout"));
        return json(200, { data: { message: "Signed out" } });
      },
      () => {},
    );
    const login = await c.apiRequest("/auth/login", {
      method: "POST",
      body: "{}",
    });
    c.setAccessToken(login.accessToken);
    const restored = await c.apiRequest("/auth/me");
    if (role === "CLIENT") {
      assert.throws(() => requireAdministrator(login.user));
      assert.throws(() => requireAdministrator(restored.user));
    } else {
      requireAdministrator(login.user);
      requireAdministrator(restored.user);
    }
    await c.apiRequest("/auth/logout", { method: "POST", body: "{}" });
    c.setAccessToken(null);
    assert.equal(c.getAccessToken(), null);
  }
});

test("application and sidebar route configuration stays administrator-only", () => {
  const app = fs.readFileSync(
    new URL("../src/App.tsx", import.meta.url),
    "utf8",
  );
  const sidebar = fs.readFileSync(
    new URL("../src/components/Sidebar.tsx", import.meta.url),
    "utf8",
  );
  const auth = fs.readFileSync(
    new URL("../src/pages/AuthPage.tsx", import.meta.url),
    "utf8",
  );
  assert.match(app, /ADMIN_SECTIONS.map/);
  assert.ok(hasSource(app, "admin?<AdminPage"));
  assert.ok(hasSource(app, "requireAdministrator(r.user)"));
  assert.ok(hasSource(auth, "requireAdministrator(result.user)"));
  assert.ok(hasSource(auth, 'navigate("/workspaces"'));
  assert.match(sidebar, /ADMIN_SECTIONS.map/);
  assert.doesNotMatch(sidebar, /WORKSPACE|Admin panel/);
  for (const path of ["/profile", '/booking"'])
    assert.ok(!sidebar.includes(path));
  assert.doesNotMatch(app, /BottomNav|BookingPage|PaymentPage|RecurringPage/);
});

const { placementIssue } = await load("placement.ts");
test("placement validates whole footprints, both floor plans and hidden/legacy neighbours", () => {
  assert.equal(placementIssue({ x: 0.3, y: 0.3 }, "1", []), null);
  for (const [x, y, floor] of [
    [0.05, 0.3, "1"],
    [0.66, 0.6, "1"],
    [0.1, 0.77, "1"],
    [0.8, 0.18, "2"],
    [0.1, 0.77, "2"],
  ])
    assert.ok(placementIssue({ x, y }, floor, []));
  assert.ok(
    placementIssue({ x: 0.4, y: 0.3 }, "1", [
      { id: "a", mapFloor: "1", mapPosition: { x: 0.3, y: 0.3 } },
    ]),
  );
  assert.equal(
    placementIssue({ x: 0.46, y: 0.3 }, "1", [
      { id: "a", mapFloor: "1", mapPosition: { x: 0.3, y: 0.3 } },
    ]),
    null,
  );
  assert.equal(
    placementIssue({ x: 0.3, y: 0.3 }, "2", [
      { id: "a", mapFloor: "1", mapPosition: { x: 0.3, y: 0.3 } },
    ]),
    null,
  );
  assert.equal(
    placementIssue({ x: 0.3, y: 0.3 }, "2", [
      { id: "a", mapPosition: { x: 0.3, y: 0.3 } },
    ]),
    null,
  );
});

test("weekly cards limit previews and expose keyboard-accessible full day details", () => {
  const source = fs.readFileSync(
    new URL("../src/components/admin/AdminMeetingRooms.tsx", import.meta.url),
    "utf8",
  );
  const modal = fs.readFileSync(
    new URL("../src/components/admin/MeetingDayDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(hasSource(source, ".slice(0,2).map"));
  assert.ok(hasSource(source, "d.bookings.length-2"));
  assert.ok(hasSource(source, "MeetingDayDialog key="));
  assert.ok(hasSource(source, "onKeyDown="));
  assert.ok(hasSource(modal, 'aria-modal="true"'));
  assert.ok(hasSource(modal, "day.bookings].sort"));
  assert.ok(hasSource(modal, "day.availableRanges.map"));
  assert.ok(hasSource(modal, "Date.parse(b.startsAt)>Date.now()"));
});

test("client and server placement geometry stay identical", () => {
  const executable = (file) =>
    ts.transpileModule(
      fs.readFileSync(new URL(file, import.meta.url), "utf8"),
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          removeComments: true,
          newLine: ts.NewLineKind.LineFeed,
        },
      },
    ).outputText;
  assert.equal(
    executable("../src/services/placement.ts"),
    executable("../../backend/src/services/placement-geometry.ts"),
  );
});

test("concurrent restoration 401 responses notify once and expose friendly expiry text", async () => {
  let expired = 0;
  const saved = storage();
  saved.setItem("ws-access-token", "expired-fixture");
  const c = createApiClient(
    "",
    saved,
    async () =>
      json(401, {
        error: {
          code: "UNAUTHENTICATED",
          message: "A valid active Bearer token is required",
        },
      }),
    () => expired++,
  );
  const results = await Promise.allSettled([
    c.apiRequest("/auth/me"),
    c.apiRequest("/auth/me"),
  ]);
  for (const r of results) {
    assert.equal(r.status, "rejected");
    assert.equal(
      r.reason.message,
      "Your session has expired. Please sign in again.",
    );
    assert.equal(r.reason.status, 401);
  }
  assert.equal(expired, 1);
  assert.equal(c.getAccessToken(), null);
  assert.equal(saved.getItem("ws-access-token"), null);
});

test("restoration network/server failures retain session and do not announce expiration", async () => {
  for (const status of [0, 500, 503]) {
    let expired = 0;
    const saved = storage();
    saved.setItem("ws-access-token", "valid-fixture");
    const c = createApiClient(
      "",
      saved,
      async () => {
        if (!status) throw TypeError("Failed to fetch");
        return json(status, { error: { message: "Unavailable" } });
      },
      () => expired++,
    );
    await assert.rejects(c.apiRequest("/auth/me"));
    assert.equal(c.getAccessToken(), "valid-fixture");
    assert.equal(expired, 0);
  }
});

test("no stored session means no expiration event; valid sessions restore repeatedly", async () => {
  let expired = 0;
  const saved = storage();
  const c = createApiClient(
    "",
    saved,
    async (url, o) => {
      if (!o.headers.get("Authorization"))
        return json(401, { error: { message: "Authentication required" } });
      return json(200, { data: { user: { role: "ADMINISTRATOR" } } });
    },
    () => expired++,
  );
  await assert.rejects(c.apiRequest("/auth/me"));
  assert.equal(expired, 0);
  c.setAccessToken("valid-fixture");
  for (let i = 0; i < 2; i++)
    requireAdministrator((await c.apiRequest("/auth/me")).user);
  assert.equal(expired, 0);
});

test("restoration UI uses a single request, retryable failures and no success toast for expiry", () => {
  const app = fs.readFileSync(
    new URL("../src/App.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(hasSource(app, "restorationRequest.current ??= apiRequest"));
  assert.ok(app.includes("session-spinner"));
  assert.ok(app.includes("setAccessError(SESSION_EXPIRED_MESSAGE)"));
  assert.ok(app.includes("setRestorationError"));
  assert.ok(!app.includes('notify("Your session ended.'));
});

test("legacy floors block only their displayed floor and self is excluded", () => {
  const legacy = [
    { id: "legacy", mapFloor: null, mapPosition: { x: 0.3, y: 0.3 } },
  ];
  assert.ok(placementIssue({ x: 0.3, y: 0.3 }, "1", legacy));
  assert.equal(placementIssue({ x: 0.3, y: 0.3 }, "2", legacy), null);
  assert.equal(placementIssue({ x: 0.3, y: 0.3 }, "1", legacy, "legacy"), null);
  assert.equal(legacy[0].mapFloor, null);
});

test("floor rendering, counts, labels and collision queries use one floor resolver", () => {
  const source = fs.readFileSync(
    new URL("../src/components/map/WorkspaceMapManager.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(!source.includes("floorOf("));
  assert.ok(!source.includes("loadFloors("));
  assert.ok(source.includes("effectiveFloor(w.mapFloor)"));
  assert.ok(source.includes("effectiveFloor(selected.mapFloor)"));
  const map = fs.readFileSync(
    new URL("../src/components/map/WorkspaceMap.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(map.includes("element.clientLeft"));
  assert.ok(map.includes("element.clientWidth"));
});

test("placement uses 1.5% wall clearance at every edge and respects restricted corners on both floors", () => {
  const clearance = 0.015,
    halfWidth = 0.16 / 2,
    halfHeight = 0.16 / 2;
  const left = clearance + halfWidth,
    right = 1 - clearance - halfWidth,
    top = clearance + halfHeight,
    bottom = 1 - clearance - halfHeight;
  for (const floor of ["1", "2"]) {
    for (const [x, y] of [
      [left, 0.4],
      [right, 0.4],
      [0.5, top],
      [0.5, bottom],
    ])
      assert.equal(placementIssue({ x, y }, floor, []), null);
    for (const [x, y] of [
      [left - 0.000001, 0.4],
      [right + 0.000001, 0.4],
      [0.5, top - 0.000001],
      [0.5, bottom + 0.000001],
    ])
      assert.match(placementIssue({ x, y }, floor, []) ?? "", /boundary/);
    assert.equal(placementIssue({ x: left, y: top }, floor, []), null);
    assert.match(
      placementIssue({ x: left, y: bottom }, floor, []) ?? "",
      /room/,
    );
    if (floor === "1") {
      assert.equal(placementIssue({ x: right, y: top }, floor, []), null);
      assert.match(
        placementIssue({ x: right, y: bottom }, floor, []) ?? "",
        /room/,
      );
    } else {
      assert.match(
        placementIssue({ x: right, y: top }, floor, []) ?? "",
        /room/,
      );
      assert.equal(placementIssue({ x: right, y: bottom }, floor, []), null);
    }
  }
});
