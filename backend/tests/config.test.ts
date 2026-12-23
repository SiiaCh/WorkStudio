import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { databaseUrlSchema } from "../src/config/database-url.js";
import { localInstant, localParts } from "../src/config/facility.js";

test("test configuration refuses the development database and other database names", () => {
  assert.equal(
    databaseUrlSchema.safeParse(
      "postgresql://user:password@localhost/workstudio_db",
    ).success,
    false,
  );
  assert.equal(
    databaseUrlSchema.safeParse(
      "postgresql://user:password@localhost/another_database",
    ).success,
    false,
  );
  assert.equal(
    databaseUrlSchema.safeParse(process.env.DATABASE_URL).success,
    true,
  );
});

test("production cannot enable mock payments", () => {
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      "await import('./src/config/env.ts')",
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL:
          "postgresql://placeholder:placeholder@localhost/workstudio_db",
        MOCK_PAYMENTS_ENABLED: "true",
        EMAIL_TRANSPORT: "smtp",
        SMTP_HOST: "localhost",
        SMTP_FROM: "test@example.com",
        PUBLIC_API_URL: "https://example.com",
        CORS_ORIGINS: "https://example.com",
        TRUST_PROXY_HOPS: "1",
      },
      encoding: "utf8",
      windowsHide: true,
    },
  );
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /Mock payments are forbidden in production/);
});

test("facility timestamps round-trip and reject missing or ambiguous DST times", () => {
  assert.deepEqual(localParts(localInstant("2027-01-15", "10:00")), {
    date: "2027-01-15",
    time: "10:00",
  });

  assert.throws(
    () => localInstant("2027-03-28", "03:30"),
    /missing or ambiguous/,
  );

  assert.throws(
    () => localInstant("2027-10-31", "03:30"),
    /missing or ambiguous/,
  );
});

test("Render production preview email accepts disabled or missing LiqPay configuration without SMTP", () => {
  for (const enabled of ["false", "true"]) {
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        "await import('./src/config/env.ts')",
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          DATABASE_URL:
            "postgresql://placeholder:placeholder@localhost/workstudio_db",
          HOST: "0.0.0.0",
          MOCK_PAYMENTS_ENABLED: "false",
          EMAIL_TRANSPORT: "preview",
          SMTP_HOST: "",
          SMTP_FROM: "",
          SMTP_USER: "",
          SMTP_PASSWORD: "",
          LIQPAY_TEST_ENABLED: enabled,
          LIQPAY_PUBLIC_KEY: "",
          LIQPAY_PRIVATE_KEY: "",
          PUBLIC_API_URL: "https://workstudio-api.onrender.com",
          CORS_ORIGINS: "https://example.com",
          TRUST_PROXY_HOPS: "1",
        },
        encoding: "utf8",
        windowsHide: true,
      },
    );

    assert.equal(
      child.status,
      0,
      "Production configuration unexpectedly required SMTP or LiqPay keys.",
    );
  }
});

test("explicit meeting offsets disambiguate repeated Kyiv local times without changing default rejection", () => {
  assert.equal(
    localInstant("2027-10-31", "03:30", "+03:00").toISOString(),
    "2027-10-31T00:30:00.000Z",
  );

  assert.equal(
    localInstant("2027-10-31", "03:30", "+02:00").toISOString(),
    "2027-10-31T01:30:00.000Z",
  );

  assert.throws(
    () => localInstant("2027-10-31", "03:30", "+01:00"),
    /missing or ambiguous/,
  );
});
import { placementIssue } from "../src/services/placement-geometry.js";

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
    ] as const)
      assert.equal(placementIssue({ x, y }, floor, []), null);
    for (const [x, y] of [
      [left - 0.000001, 0.4],
      [right + 0.000001, 0.4],
      [0.5, top - 0.000001],
      [0.5, bottom + 0.000001],
    ] as const)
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
