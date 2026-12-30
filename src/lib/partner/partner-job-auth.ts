import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { authorizePartnerStaff, type PartnerStaffCheck } from "@/lib/partner/partner-admin-auth";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return false;
  }

  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!provided) {
    return false;
  }

  // Hash both sides so lengths match and comparison is constant time.
  return timingSafeEqual(digest(provided), digest(secret));
}

export type PartnerJobCaller = { via: "cron" } | { via: "admin"; email: string };

/**
 * Cron-style jobs accept either `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this
 * automatically when CRON_SECRET is set) or a signed-in admin with the required staff role.
 * Admin sessions are accepted for POST only. Fails closed: with no CRON_SECRET configured
 * only admins can run jobs.
 */
export async function authorizePartnerJob(
  request: Request,
  adminCheck: PartnerStaffCheck
): Promise<{ ok: true; caller: PartnerJobCaller } | { ok: false; response: NextResponse }> {
  if (hasValidCronSecret(request)) {
    return { ok: true, caller: { via: "cron" } };
  }

  // Cookie-authenticated admins must POST (no state changes on GET, which is CSRF-prone).
  if (request.method !== "POST") {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const auth = await authorizePartnerStaff(adminCheck);
  if (auth.ok) {
    return { ok: true, caller: { via: "admin", email: auth.access.actor.email } };
  }

  return {
    ok: false,
    response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
  };
}
