import { createVerify, generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  bigquery,
  exitFeedback,
  posthog,
  saveExitFeedback,
} from "@/lib/sources";

type Call = { url: string; init: RequestInit };
let calls: Call[];
/** Answers each fetch from the first matching URL fragment. */
function serve(answers: Record<string, unknown>) {
  calls = [];
  vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const hit = Object.keys(answers).find((part) => String(url).includes(part));
    const body = hit ? answers[hit] : undefined;
    return typeof body === "number" || !hit
      ? new Response("no", { status: (body as number) ?? 500 })
      : Response.json(body);
  });
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  process.env.POSTHOG_PERSONAL_API_KEY = "phx";
  process.env.POSTHOG_PROD_PROJECT_ID = "42";
  process.env.POSTHOG_API_HOST = "https://ph.test/";
});
afterEach(() => vi.unstubAllGlobals());

test("posthog rows are keyed by column, and the values go as query variables", async () => {
  serve({ "/query/": { columns: ["day", "n"], results: [["2026-12-01", 3]] } });
  expect(await posthog("SELECT {uid}", { uid: "u-1" })).toEqual([
    { day: "2026-12-01", n: 3 },
  ]);
  expect(calls[0].url).toBe("https://ph.test/api/projects/42/query/");
  expect(new Headers(calls[0].init.headers).get("Authorization")).toBe(
    "Bearer phx",
  );
  expect(JSON.parse(calls[0].init.body as string)).toEqual({
    query: {
      kind: "HogQLQuery",
      query: "SELECT {uid}",
      values: { uid: "u-1" },
    },
  });
});

test("a failed or unconfigured source is a 502 for that metric", async () => {
  serve({ "/query/": 500 });
  await expect(posthog("q", {})).rejects.toMatchObject({ status: 502 });
  delete process.env.POSTHOG_PERSONAL_API_KEY;
  await expect(posthog("q", {})).rejects.toMatchObject({
    code: "dashboard_source_failed",
  });
});

const flag = {
  id: 7,
  key: "exit_feedback",
  active: true,
  filters: {
    groups: [
      { properties: [{ key: "exit_feedback_shown" }], rollout_percentage: 100 },
    ],
    payloads: { true: '{"min_turns": 10}' },
  },
};

test("exit feedback reads the flag, with defaults for what it lacks", async () => {
  serve({ "feature_flags/": { results: [{ key: "exit_feedback_2" }, flag] } });
  expect(await exitFeedback()).toEqual({
    enabled: true,
    min_turns: 10,
    rollout_pct: 100,
  });
  serve({
    "feature_flags/": {
      results: [{ id: 7, key: "exit_feedback", filters: {} }],
    },
  });
  expect(await exitFeedback()).toEqual({
    enabled: false,
    min_turns: 10,
    rollout_pct: 100,
  });
  serve({ "feature_flags/": { results: [] } });
  await expect(exitFeedback()).rejects.toMatchObject({ status: 502 });
});

test("saving exit feedback keeps the condition's properties", async () => {
  serve({ "feature_flags/": { results: [flag] } });
  await saveExitFeedback({ enabled: false, min_turns: 5, rollout_pct: 20 });
  const patch = calls[1];
  expect(patch.url).toBe("https://ph.test/api/projects/42/feature_flags/7/");
  expect(patch.init.method).toBe("PATCH");
  expect(JSON.parse(patch.init.body as string)).toEqual({
    active: false,
    filters: {
      groups: [
        {
          properties: [{ key: "exit_feedback_shown" }],
          rollout_percentage: 20,
        },
      ],
      payloads: { true: '{"min_turns":5}' },
    },
  });
});

test("bigquery signs in as the service account and turns cells back into numbers", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  process.env.GCP_BILLING_PROJECT_ID = "billing";
  process.env.GCP_BILLING_TABLE = "p.d.t";
  process.env.GCP_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: "sa@p.iam.gserviceaccount.com",
    token_uri: "https://token.test/token",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  serve({
    "token.test": { access_token: "ya29", expires_in: 3600 },
    "/queries": {
      jobComplete: true,
      schema: {
        fields: [
          { name: "id", type: "STRING" },
          { name: "usd", type: "FLOAT" },
          { name: "n", type: "INTEGER" },
          { name: "none", type: "FLOAT" },
        ],
      },
      rows: [{ f: [{ v: "2026-12" }, { v: "12.5" }, { v: "3" }, { v: null }] }],
    },
  });
  expect(await bigquery("SELECT 1 FROM `{table}`")).toEqual([
    { id: "2026-12", usd: 12.5, n: 3, none: null },
  ]);
  const assertion = (calls[0].init.body as URLSearchParams).get("assertion")!;
  const [head, claims, signature] = assertion.split(".");
  expect(
    createVerify("RSA-SHA256")
      .update(`${head}.${claims}`)
      .verify(publicKey, signature, "base64url"),
  ).toBe(true);
  expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject(
    {
      iss: "sa@p.iam.gserviceaccount.com",
      aud: "https://token.test/token",
      scope: "https://www.googleapis.com/auth/bigquery.readonly",
    },
  );
  expect(calls[1].url).toBe(
    "https://bigquery.googleapis.com/bigquery/v2/projects/billing/queries",
  );
  expect(new Headers(calls[1].init.headers).get("Authorization")).toBe(
    "Bearer ya29",
  );
  expect(JSON.parse(calls[1].init.body as string).query).toBe(
    "SELECT 1 FROM `p.d.t`",
  );
});
