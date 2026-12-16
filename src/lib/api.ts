import type { z } from "zod";

export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 500,
  ) {
    super(code);
  }
}

/** A request to this app's own API; anything but 2xx is thrown as an ApiError. */
export async function request(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (typeof options.body === "string")
    headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...options, headers });
  } catch (error) {
    options.signal?.throwIfAborted();
    if (!(error instanceof TypeError)) throw error;
    throw new ApiError("network_error", 0);
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new ApiError(
      typeof error?.code === "string" ? error.code : "http_error",
      response.status,
    );
  }
  return response;
}

export async function api<T>(
  path: string,
  schema: z.ZodType<T>,
  options: RequestInit = {},
): Promise<T> {
  return schema.parse(await (await request(path, options)).json());
}
