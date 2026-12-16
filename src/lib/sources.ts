// Where the dashboard reads from: PostHog's query and feature flag APIs, and the GCP billing
// export in BigQuery. A missing setting or a failed call fails only the metric that asked.
import { createSign } from "node:crypto";
import { Fail } from "./server";

const TIMEOUT_MS = 60_000;
const failed = () => new Fail("dashboard_source_failed", 502);

async function send(what: string, url: string, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    console.warn(`dashboard ${what} failed: ${error}`);
    throw failed();
  }
  if (!response.ok) {
    const body = (await response.text()).slice(0, 300);
    console.warn(`dashboard ${what} status ${response.status}: ${body}`);
    throw failed();
  }
  return response.json();
}

function posthogProject(path: string) {
  const key = process.env.POSTHOG_PERSONAL_API_KEY;
  const project = process.env.POSTHOG_PROD_PROJECT_ID;
  if (!key || !project) {
    console.warn("dashboard posthog settings missing");
    throw failed();
  }
  const host = (
    process.env.POSTHOG_API_HOST || "https://us.posthog.com"
  ).replace(/\/+$/, "");
  return {
    url: `${host}/api/projects/${project}/${path}`,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
  };
}

type Row = Record<string, unknown>;

export async function posthog(query: string, values: Record<string, unknown>) {
  const { url, headers } = posthogProject("query/");
  const json = await send("posthog", url, {
    method: "POST",
    headers,
    body: JSON.stringify({ query: { kind: "HogQLQuery", query, values } }),
  });
  const columns: string[] = json.columns;
  return (json.results as unknown[][]).map((result) =>
    Object.fromEntries(columns.map((column, i) => [column, result[i]])),
  );
}

const EXIT_FEEDBACK = "exit_feedback";
export type ExitFeedback = {
  enabled: boolean;
  min_turns: number;
  rollout_pct: number;
};

async function exitFeedbackFlag() {
  const { url, headers } = posthogProject(
    `feature_flags/?search=${EXIT_FEEDBACK}`,
  );
  const json = await send("posthog", url, { headers });
  const flag = (json.results as Row[] | undefined)?.find(
    (candidate) => candidate.key === EXIT_FEEDBACK,
  );
  if (!flag) {
    console.warn(`dashboard flag ${EXIT_FEEDBACK} missing`);
    throw failed();
  }
  return flag as { id: number; active?: boolean; filters?: Row };
}

/** The exit feedback modal's settings, read from the flag on every request. */
export async function exitFeedback(): Promise<ExitFeedback> {
  const flag = await exitFeedbackFlag();
  const filters = flag.filters ?? {};
  let payload = (filters.payloads as Row | undefined)?.true;
  if (typeof payload === "string")
    try {
      payload = JSON.parse(payload);
    } catch {
      payload = null;
    }
  const minTurns = (payload as Row | null | undefined)?.min_turns;
  const rollout = (filters.groups as Row[] | undefined)?.[0]
    ?.rollout_percentage;
  return {
    enabled: flag.active === true,
    min_turns:
      Number.isInteger(minTurns) &&
      (minTurns as number) >= 1 &&
      (minTurns as number) <= 999
        ? (minTurns as number)
        : 10,
    rollout_pct: typeof rollout === "number" ? Math.trunc(rollout) : 100,
  };
}

/** Writes only the switch, the first condition's rollout and the payload; the condition's properties stay. */
export async function saveExitFeedback(settings: ExitFeedback) {
  const flag = await exitFeedbackFlag();
  const filters: Row = structuredClone(flag.filters ?? {});
  const groups = Array.isArray(filters.groups) ? (filters.groups as Row[]) : [];
  groups[0] = { ...groups[0], rollout_percentage: settings.rollout_pct };
  filters.groups = groups;
  filters.payloads = {
    ...(filters.payloads as Row | undefined),
    true: JSON.stringify({ min_turns: settings.min_turns }),
  };
  const { url, headers } = posthogProject(`feature_flags/${flag.id}/`);
  await send("posthog", url, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ active: settings.enabled, filters }),
  });
}

const BILLING_TABLE =
  "project-9adb5d79-50fa-4c83-839.billing_export.gcp_billing_export_v1_01E0A0_59ACD9_E295F5";
const SCOPE = "https://www.googleapis.com/auth/bigquery.readonly";
// The service account JSON it was made for, the token and when to stop using it.
let token: { account: string; access: string; until: number } | undefined;

/** A service-account OAuth token: a JWT signed with its private key, exchanged at its token_uri. */
async function accessToken(serviceAccount: string) {
  if (token && token.account === serviceAccount && token.until > Date.now())
    return token.access;
  const account = JSON.parse(serviceAccount);
  const now = Math.floor(Date.now() / 1000);
  const b64 = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned =
    b64({ alg: "RS256", typ: "JWT" }) +
    "." +
    b64({
      iss: account.client_email,
      scope: SCOPE,
      aud: account.token_uri,
      iat: now,
      exp: now + 3600,
    });
  const signature = createSign("RSA-SHA256")
    .update(unsigned)
    .sign(account.private_key, "base64url");
  const json = await send("gcp token", account.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  // A minute early, so a token never runs out between this check and BigQuery reading it.
  token = {
    account: serviceAccount,
    access: json.access_token,
    until: Date.now() + (json.expires_in - 60) * 1000,
  };
  return token.access;
}

/** BigQuery `jobs.query`; its cells are strings, so numbers are turned back into numbers. */
export async function bigquery(query: string) {
  const account = process.env.GCP_SERVICE_ACCOUNT_JSON;
  const project = process.env.GCP_BILLING_PROJECT_ID;
  if (!account || !project) {
    console.warn("dashboard bigquery settings missing");
    throw failed();
  }
  let access: string;
  try {
    access = await accessToken(account);
  } catch (error) {
    if (error instanceof Fail) throw error;
    console.warn(`dashboard gcp token failed: ${error}`);
    throw failed();
  }
  const json = await send(
    "bigquery",
    `https://bigquery.googleapis.com/bigquery/v2/projects/${project}/queries`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        // {table} is the billing export table from the settings, never a request value.
        query: query.replace(
          "{table}",
          process.env.GCP_BILLING_TABLE || BILLING_TABLE,
        ),
        useLegacySql: false,
        location: "US",
        timeoutMs: TIMEOUT_MS,
      }),
    },
  );
  if (json.jobComplete !== true) {
    console.warn("dashboard bigquery job not complete");
    throw failed();
  }
  const fields: { name: string; type: string }[] = json.schema.fields;
  return ((json.rows ?? []) as { f: { v: string | null }[] }[]).map((cells) =>
    Object.fromEntries(
      fields.map(({ name, type }, i) => {
        const v = cells.f[i].v;
        if (v == null) return [name, null];
        if (
          [
            "INTEGER",
            "INT64",
            "FLOAT",
            "FLOAT64",
            "NUMERIC",
            "BIGNUMERIC",
          ].includes(type)
        )
          return [name, Number(v)];
        if (type === "BOOLEAN" || type === "BOOL") return [name, v === "true"];
        return [name, v];
      }),
    ),
  );
}
