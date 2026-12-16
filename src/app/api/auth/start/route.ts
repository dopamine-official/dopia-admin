import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { cookie } from "@/lib/server";

/** Sends the browser to Google, which asks which account every time. */
export function GET(request: NextRequest) {
  const client = process.env.GOOGLE_CLIENT_ID;
  if (!client)
    return NextResponse.redirect(new URL("/", request.nextUrl.origin));
  const state = randomBytes(16).toString("hex");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: client,
    redirect_uri: `${request.nextUrl.origin}/api/auth/callback`,
    response_type: "code",
    scope: "openid email",
    state,
    prompt: "select_account",
  }).toString();
  const response = NextResponse.redirect(url);
  response.cookies.set("admin_login_state", state, cookie(600, "/api/auth"));
  return response;
}
