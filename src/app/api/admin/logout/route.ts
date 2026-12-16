import { cookie, SESSION } from "@/lib/server";

export async function POST() {
  const response = new Response(null, { status: 204 });
  response.headers.append(
    "Set-Cookie",
    `${SESSION}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${cookie(0).secure ? "; Secure" : ""}`,
  );
  return response;
}
