import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { withEmails } from "@/lib/backend";

const member = "0193f2a4-7c1e-7b55-9a3d-2f4e8c1b6a91";
const guest = "0193f2a4-7c1e-7b55-9a3d-2f4e8c1b6a92";
const rows = [
  { account_id: member, turns: 3 },
  { account_id: member, turns: 1 },
  { account_id: guest, turns: 0 },
  { account_id: "not-an-account", turns: 0 },
];
let sent: { url: string; init: RequestInit }[];
function serve(answer: () => Response) {
  sent = [];
  vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit = {}) => {
    sent.push({ url: String(url), init });
    return answer();
  });
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  process.env.BACKEND_URL = "https://api.test";
  process.env.ADMIN_API_KEY = "key-1";
});
afterEach(() => vi.unstubAllGlobals());

test("members get their email, everyone else null, from one keyed call", async () => {
  serve(() =>
    Response.json({ accounts: [{ account_id: member, email: "a@b.com" }] }),
  );
  expect(await withEmails(rows)).toEqual([
    { account_id: member, turns: 3, email: "a@b.com" },
    { account_id: member, turns: 1, email: "a@b.com" },
    { account_id: guest, turns: 0, email: null },
    { account_id: "not-an-account", turns: 0, email: null },
  ]);
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toBe("https://api.test/api/v1/admin/accounts/emails");
  expect(new Headers(sent[0].init.headers).get("Authorization")).toBe(
    "Bearer key-1",
  );
  expect(JSON.parse(sent[0].init.body as string)).toEqual({
    account_ids: [member, guest],
  });
});

test("a failed lookup leaves the rows as they were", async () => {
  // A backend that does not know the path yet answers 404.
  serve(() => new Response("{}", { status: 404 }));
  expect(await withEmails(rows)).toEqual(rows);
  serve(() => {
    throw new Error("down");
  });
  expect(await withEmails(rows)).toEqual(rows);
});

test("rows without accounts ask nothing", async () => {
  serve(() => Response.json({ accounts: [] }));
  expect(await withEmails([{ day: "2026-12-01" }])).toEqual([
    { day: "2026-12-01" },
  ]);
  expect(sent).toHaveLength(0);
});
