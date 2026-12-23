import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin/admin-auth";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!provided) return false;
  return timingSafeEqual(digest(provided), digest(secret));
}

export async function authorizeSocialJob(
  request: Request
): Promise<{ ok: true; via: "cron" | "admin" } | { ok: false; response: NextResponse }> {
  if (hasValidCronSecret(request)) return { ok: true, via: "cron" };
  if (request.method !== "POST") {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const session = await getAdminSession();
  if (!session) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  return { ok: true, via: "admin" };
}
