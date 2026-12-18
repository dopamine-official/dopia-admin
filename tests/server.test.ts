import { beforeEach, expect, test } from "vitest";
import { METRICS } from "@/lib/metrics";
import { isAdmin, seal, SESSION_SECONDS, unseal } from "@/lib/server";

beforeEach(() => {
  process.env.SESSION_SECRET = "test-secret";
  process.env.ADMIN_EMAILS = "a@example.com, B@example.com";
});

test("a sealed session opens only while it is signed, fresh and on the list", () => {
  const token = seal("a@example.com", 0);
  expect(unseal(token, 1000)).toBe("a@example.com");
  expect(unseal(token, SESSION_SECONDS * 1000)).toBeNull();
  expect(
    unseal(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"), 1000),
  ).toBeNull();
  const forged = Buffer.from(
    JSON.stringify({ email: "a@example.com", exp: 9e9 }),
  ).toString("base64url");
  expect(unseal(`${forged}.${token.split(".")[1]}`, 1000)).toBeNull();
  expect(unseal(undefined)).toBeNull();
  expect(unseal("garbage")).toBeNull();

  process.env.ADMIN_EMAILS = "";
  expect(unseal(token, 1000)).toBeNull();
  process.env.ADMIN_EMAILS = "a@example.com";
  process.env.SESSION_SECRET = "other";
  expect(unseal(token, 1000)).toBeNull();
  delete process.env.SESSION_SECRET;
  expect(unseal(token, 1000)).toBeNull();
});

test("admin addresses ignore case and spaces", () => {
  expect(isAdmin("b@example.com")).toBe(true);
  expect(isAdmin("c@example.com")).toBe(false);
});

test("each metric's query asks only for the values its request fills", () => {
  for (const [id, metric] of Object.entries(METRICS)) {
    const used = new Set(metric.query.match(/\{(uid|offset|character)\}/g));
    expect(used.has("{uid}"), id).toBe(metric.source === "USER");
    expect(used.has("{offset}"), id).toBe(metric.pageSize > 0);
    expect(used.has("{character}"), id).toBe(metric.needsCharacter);
  }
});

test("aggregates leave out the developer cohort wherever they read events", () => {
  for (const [id, metric] of Object.entries(METRICS)) {
    const reads = metric.query.match(/FROM events WHERE/g) ?? [];
    const filtered =
      metric.query.match(
        /FROM events WHERE person_id NOT IN COHORT '개발자' AND/g,
      ) ?? [];
    if (metric.source === "EVENTS") {
      expect(reads.length, id).toBeGreaterThan(0);
      expect(filtered.length, id).toBe(reads.length);
    } else expect(filtered.length, id).toBe(0);
  }
});
