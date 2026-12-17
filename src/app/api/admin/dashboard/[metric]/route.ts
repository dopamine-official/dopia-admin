import { withEmails } from "@/lib/backend";
import { METRICS, type Metric } from "@/lib/metrics";
import { dashboardRows, preview } from "@/lib/preview";
import { admin, Fail } from "@/lib/server";
import { bigquery, posthog } from "@/lib/sources";

export const maxDuration = 60;

const UID = /^[A-Za-z0-9-]{1,64}$/;
const CHARACTER = /^h[0-9A-F]{1,400}$/;
const TTL_MS = 5 * 60_000;
// Successes are kept 5 minutes per metric and the values it used, in this instance only;
// a failure is never kept, so the next request reads again.
const cache = new Map<string, { until: number; rows: unknown[] }>();
// The tables that name accounts: their rows also say whose Google address each one is.
const WITH_EMAILS = new Set(["users_recent", "user_profile", "feedback_list"]);

function read(metric: Metric, values: Record<string, unknown>) {
  if (metric.source === "BIGQUERY") return bigquery(metric.query);
  // shortcut: PostHog 청구 조회 API 미확인, 확인되면 구현
  if (metric.source === "BILLING")
    throw new Fail("dashboard_source_failed", 502);
  return posthog(metric.query, values);
}

export const GET = admin(
  async (request, context: { params: Promise<{ metric: string }> }) => {
    const { metric: id } = await context.params;
    const metric = Object.hasOwn(METRICS, id) ? METRICS[id] : undefined;
    if (!metric) throw new Fail("not_found", 404);
    const search = request.nextUrl.searchParams;
    const [uid, page, character, refresh] = [
      "uid",
      "page",
      "character",
      "refresh",
    ].map((name) => search.get(name));
    const user = metric.source === "USER";
    const pageNumber =
      page != null && /^\d{1,4}$/.test(page) ? Number(page) : 0;
    const errors = [
      user && uid == null && { field: "uid", reason: "required" },
      uid != null && !UID.test(uid) && { field: "uid", reason: "format" },
      page != null && pageNumber < 1 && { field: "page", reason: "range" },
      metric.needsCharacter &&
        character == null && { field: "character", reason: "required" },
      character != null &&
        !CHARACTER.test(character) && { field: "character", reason: "format" },
      refresh != null &&
        refresh !== "true" &&
        refresh !== "false" && { field: "refresh", reason: "format" },
    ].filter(Boolean);
    if (errors.length) throw new Fail("invalid_input", 422, errors);
    const values: Record<string, unknown> = {};
    if (user) values.uid = uid;
    if (metric.pageSize > 0)
      values.offset = (Math.max(pageNumber, 1) - 1) * metric.pageSize;
    if (metric.needsCharacter) values.character = character;

    if (preview(process.env.POSTHOG_PERSONAL_API_KEY))
      return Response.json({
        rows: dashboardRows[id]?.(Math.max(pageNumber, 1)) ?? [],
      });

    const key = `${id}|${JSON.stringify(values)}`;
    const now = Date.now();
    const kept = cache.get(key);
    if (refresh !== "true" && kept && kept.until > now)
      return Response.json({ rows: kept.rows });
    const found = await read(metric, values);
    const rows = WITH_EMAILS.has(id) ? await withEmails(found) : found;
    for (const [k, v] of cache) if (v.until <= now) cache.delete(k);
    cache.set(key, { until: now + TTL_MS, rows });
    return Response.json({ rows });
  },
);
