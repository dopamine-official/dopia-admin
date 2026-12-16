// What every route handler shares: the admin session and the error shape.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export const SESSION = "admin_session";
export const SESSION_SECONDS = 2 * 60 * 60;

export class Fail extends Error {
  constructor(
    public code: string,
    public status: number,
    public detail: unknown[] = [],
  ) {
    super(code);
  }
}
export const failure = (code: string, status: number, detail: unknown[] = []) =>
  Response.json({ code, message: code, detail }, { status });

function admins() {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}
export const isAdmin = (email: string) =>
  admins().includes(email.toLowerCase());

const mac = (secret: string, body: string) =>
  createHmac("sha256", secret).update(body).digest("base64url");

/** The cookie value: who signed in and until when, signed so it cannot be made up. */
export function seal(email: string, now = Date.now()): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const body = Buffer.from(
    JSON.stringify({ email, exp: Math.floor(now / 1000) + SESSION_SECONDS }),
  ).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}

/** The signed-in admin, or null: unsigned, expired, or no longer on the list. */
export function unseal(token: string | undefined, now = Date.now()) {
  const secret = process.env.SESSION_SECRET;
  const [body, sign] = (token ?? "").split(".");
  if (!secret || !body || !sign) return null;
  const want = Buffer.from(mac(secret, body));
  const got = Buffer.from(sign);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { email, exp } = JSON.parse(
      Buffer.from(body, "base64url").toString(),
    );
    if (typeof email !== "string" || typeof exp !== "number") return null;
    return exp > now / 1000 && isAdmin(email) ? email : null;
  } catch {
    return null;
  }
}

export const cookie = (maxAge: number, path = "/") => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path,
  maxAge,
});

/**
 * Wraps a route handler: without an admin session it answers 404, as if nothing were here.
 * `next dev` on a developer's machine skips the login; a deployment never does.
 */
export function admin<C>(
  handler: (request: NextRequest, context: C) => Promise<Response>,
) {
  return async (request: NextRequest, context: C) => {
    const open = process.env.NODE_ENV === "development";
    if (!open && !unseal(request.cookies.get(SESSION)?.value))
      return failure("not_found", 404);
    try {
      return await handler(request, context);
    } catch (error) {
      if (error instanceof Fail)
        return failure(error.code, error.status, error.detail);
      console.error(error);
      return failure("internal_error", 500);
    }
  };
}
