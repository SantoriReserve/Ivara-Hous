import { NextResponse } from "next/server";
import {
  ADMIN_PIN_COOKIE,
  adminPinCookieOptions,
  createPinSessionToken,
  evaluatePinAttempt,
  pinClientKey,
} from "@/lib/admin/admin-pin-auth";

export async function POST(request: Request) {
  let code = "";
  try {
    const body = (await request.json()) as { code?: string };
    code = typeof body.code === "string" ? body.code : "";
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const decision = evaluatePinAttempt({ code, clientKey: pinClientKey(request) });
  if (!decision.ok) {
    const response = NextResponse.json({ error: decision.error }, { status: decision.status });
    if (decision.retryAfterSec) {
      response.headers.set("Retry-After", String(decision.retryAfterSec));
    }
    return response;
  }

  try {
    const token = await createPinSessionToken();
    const response = NextResponse.json({ ok: true });
    response.cookies.set(adminPinCookieOptions(token));
    return response;
  } catch {
    console.error("[admin-pin] session was not issued");
    return NextResponse.json({ error: "Admin access is not configured." }, { status: 503 });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: ADMIN_PIN_COOKIE,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  return response;
}
