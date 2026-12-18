import { Fail } from "./server";

/** The dopia backend's admin API, called with the key only this server holds. */
export async function backend(path: string, init: RequestInit = {}) {
  const base = process.env.BACKEND_URL;
  const key = process.env.ADMIN_API_KEY;
  if (!base || !key) {
    console.warn("backend settings missing");
    throw new Fail("backend_unavailable", 502);
  }
  let response: Response;
  try {
    response = await fetch(new URL(`/api/v1/admin${path}`, base), {
      ...init,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.warn(`backend ${path} failed: ${error}`);
    throw new Fail("backend_unavailable", 502);
  }
  // A 404 from here would read as "signed out" in the browser; the backend refusing the key
  // (or not knowing the path) is a broken setting instead.
  if (response.status === 404 && init.method !== "PATCH")
    throw new Fail("backend_unavailable", 502);
  return new Response(response.status === 204 ? null : await response.text(), {
    status: response.status,
    headers: { "Content-Type": "application/json" },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Adds `email` to rows that carry an `account_id`: the member's address, or null for a guest
 * or a withdrawn account. A failed lookup leaves the rows as they were, so the table still
 * shows. Emails are never logged.
 */
export async function withEmails(rows: Record<string, unknown>[]) {
  // The backend takes 100 IDs a call; no table here shows more accounts than that.
  const ids = [
    ...new Set(
      rows.map((row) => String(row.account_id)).filter((id) => UUID.test(id)),
    ),
  ].slice(0, 100);
  if (!ids.length) return rows;
  try {
    const response = await backend("/accounts/emails", {
      method: "POST",
      body: JSON.stringify({ account_ids: ids }),
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const { accounts } = (await response.json()) as {
      accounts: { account_id: string; email: string }[];
    };
    const emails = new Map(accounts.map((a) => [a.account_id, a.email]));
    return rows.map((row) => ({
      ...row,
      email: emails.get(String(row.account_id)) ?? null,
    }));
  } catch (error) {
    console.warn(
      `account emails failed: ${error instanceof Fail ? error.code : error}`,
    );
    return rows;
  }
}
