import { Fail } from "./server";

/** The dopia backend's model API, called with the key only this server holds. */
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
