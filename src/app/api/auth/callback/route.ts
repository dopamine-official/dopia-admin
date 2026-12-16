import { NextResponse, type NextRequest } from "next/server";
import { cookie, isAdmin, seal, SESSION, SESSION_SECONDS } from "@/lib/server";

/** Google's answer: the address it verified, or nothing. */
async function verifiedEmail(code: string, origin: string) {
  const client = process.env.GOOGLE_CLIENT_ID ?? "";
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: client,
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: `${origin}/api/auth/callback`,
      grant_type: "authorization_code",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return null;
  // The ID token came straight from Google over TLS, so its claims are read without
  // checking the signature again.
  const { id_token } = await response.json();
  const claims = JSON.parse(
    Buffer.from(String(id_token).split(".")[1] ?? "", "base64url").toString(),
  );
  return claims.aud === client &&
    claims.email_verified === true &&
    typeof claims.email === "string"
    ? (claims.email as string)
    : null;
}

/** An admin address gets the session; any other account is turned away. */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const to = (path: string) => {
    const response = NextResponse.redirect(new URL(path, origin));
    response.cookies.set("admin_login_state", "", cookie(0, "/api/auth"));
    return response;
  };
  const state = searchParams.get("state");
  const code = searchParams.get("code");
  // Cancelled at Google, or a callback this browser did not start.
  if (
    !code ||
    !state ||
    state !== request.cookies.get("admin_login_state")?.value
  )
    return to("/");
  let email: string | null = null;
  try {
    email = await verifiedEmail(code, origin);
  } catch (error) {
    console.warn(`admin login failed: ${error}`);
    return to("/");
  }
  if (!email || !isAdmin(email)) return to("/?denied=1");
  const response = to("/");
  response.cookies.set(SESSION, seal(email), cookie(SESSION_SECONDS));
  return response;
}
