import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  buildAdminSession,
  sessionCookieOptions,
} from "@/lib/create-admin-session";
import { verifyAdminSession } from "@/lib/admin-session";
import { revokeRefreshTokens } from "@/lib/firebase-auth-workers";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: { idToken?: string } = {};
  try {
    body = (await request.json()) as { idToken?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "server", detail: "json-invalido" },
      { status: 400 },
    );
  }

  const result = await buildAdminSession(body.idToken ?? "");
  if (!result.ok) {
    const status = result.error === "forbidden" ? 403 : 500;
    return NextResponse.json(result, { status });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(
    ADMIN_SESSION_COOKIE,
    result.sessionCookie,
    sessionCookieOptions(result.maxAge),
  );
  return response;
}

export async function DELETE() {
  const session = await verifyAdminSession();
  if (session) {
    await revokeRefreshTokens(session.uid).catch(() => {});
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_SESSION_COOKIE, "", {
    ...sessionCookieOptions(0),
    maxAge: 0,
  });
  return response;
}
