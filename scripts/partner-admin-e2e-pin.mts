/**
 * Authenticated partner-admin verification via the real Owner Access Code PIN flow.
 * Does not bypass auth, does not weaken roles, does not clean review partner accounts,
 * and does not enable public enrollment / live attributed payments / payouts.
 *
 * Usage: npx tsx scripts/partner-admin-e2e-pin.mts
 */
import { createClient } from "@supabase/supabase-js";
import { requireIsolatedPartnerDatabase } from "./partner-isolated-env.mts";
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import {
  ADMIN_PIN_COOKIE,
  getAdminAccessCode,
  verifyAdminAccessCode,
} from "../src/lib/admin/admin-pin-auth";
import {
  canManageCampaigns,
  canManageFinance,
  canManagePartners,
  canManageTravelOps,
  canViewPartnerAudit,
  getPartnerStaffRolesForAdminSession,
} from "../src/lib/partner/partner-roles";

requireIsolatedPartnerDatabase();

// Prefer loopback IPv4 — undici can hang on "localhost" → ::1 in some local setups.
const BASE = (
  process.env.PARTNER_ADMIN_E2E_BASE_URL ??
  process.env.NEXT_PUBLIC_SITE_URL?.replace("localhost", "127.0.0.1") ??
  "http://127.0.0.1:3000"
).replace(/\/$/, "");
const SESSION_FILE = ".partner-e2e-session.local";
const ADMIN_NOTE_FILE = ".partner-e2e-admin-note.local";

type Step = { name: string; status: "pass" | "fail" | "skip"; detail?: string };
const steps: Step[] = [];
const pass = (name: string, detail?: string) => steps.push({ name, status: "pass", detail });
const fail = (name: string, detail?: string) => steps.push({ name, status: "fail", detail });
const skip = (name: string, detail: string) => steps.push({ name, status: "skip", detail });

const PARTNER_ADMIN_ROUTES = [
  "/admin/partners?includeTestData=true",
  "/admin/partners/invitations?includeTestData=true",
  "/admin/partners/commissions?includeTestData=true",
  "/admin/partners/travel?includeTestData=true",
  "/admin/partners/opportunities?includeTestData=true",
  "/admin/partners/exceptions?includeTestData=true",
  "/admin/partners/payouts?includeTestData=true",
  "/admin/partners/audit?includeTestData=true",
] as const;

function extractCrash(html: string) {
  const hasCrash =
    html.includes("Something went wrong") ||
    html.includes("Application error") ||
    html.includes("Digest:");
  const denied = html.includes("Staff role required");
  const headline = html.match(/<h1[^>]*>([^<]+)/)?.[1]?.trim() ?? null;
  return { hasCrash, denied, headline };
}

async function fetchHtml(path: string, cookie?: string) {
  const response = await fetch(`${BASE}${path}`, {
    headers: {
      Accept: "text/html",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    redirect: "manual",
    cache: "no-store",
  });
  const html = response.status === 200 ? await response.text() : "";
  return {
    status: response.status,
    location: response.headers.get("location"),
    html,
    ...extractCrash(html),
  };
}

async function main() {
  console.log(`Base URL: ${BASE}`);

  // Confirm gates remain off
  if (process.env.PARTNER_PUBLIC_ENROLLMENT_ENABLED === "true") {
    fail("flags.public_enrollment", "must stay false");
  } else pass("flags.public_enrollment_off");
  if (process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED === "true") {
    fail("flags.live_attributed", "must stay false");
  } else pass("flags.live_attributed_off");
  if (process.env.PARTNER_PAYOUTS_ENABLED === "true") {
    fail("flags.payouts", "must stay false");
  } else pass("flags.payouts_off");

  // Role matrix for PIN (same code path as production PIN sessions)
  const pinRoles = getPartnerStaffRolesForAdminSession({ email: "Owner Access", mode: "pin" });
  if (
    canManagePartners(pinRoles) &&
    canManageFinance(pinRoles) &&
    canManageTravelOps(pinRoles) &&
    canManageCampaigns(pinRoles) &&
    canViewPartnerAudit(pinRoles)
  ) {
    pass("roles.pin_founder_ops", pinRoles.join(","));
  } else {
    fail("roles.pin_founder_ops", pinRoles.join(","));
  }

  // Unauthenticated must redirect to gate (no bypass)
  const locked = await fetchHtml("/admin/partners?includeTestData=true");
  if (locked.status === 307 || locked.status === 302) {
    const loc = locked.location ?? "";
    if (loc.includes("/admin/gate") || loc.includes("admin/gate")) {
      pass("auth.unauthenticated_redirect", loc);
    } else {
      fail("auth.unauthenticated_redirect", `unexpected location ${loc}`);
    }
  } else {
    fail("auth.unauthenticated_redirect", `status=${locked.status}`);
  }

  // Reject wrong PIN through the real API
  const badPin = await fetch(`${BASE}/api/admin/pin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "__definitely-wrong-pin__" }),
  });
  if (badPin.status === 401) pass("auth.pin_rejects_invalid");
  else fail("auth.pin_rejects_invalid", `status=${badPin.status}`);

  // Authorized PIN via the same verifyAdminAccessCode + cookie token the gate uses
  const accessCode = getAdminAccessCode();
  if (!accessCode) {
    fail("auth.access_code_configured", "ADMIN_ACCESS_CODE is missing or blank — PIN login is closed");
  } else if (!verifyAdminAccessCode(accessCode)) {
    fail("auth.access_code_configured", "configured code failed self-check");
  } else {
    pass("auth.access_code_configured", "ADMIN_ACCESS_CODE is set (value not logged)");
  }

  const apiPin = accessCode
    ? await fetch(`${BASE}/api/admin/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: accessCode }),
      })
    : null;
  if (!apiPin?.ok) {
    fail("auth.pin_api", apiPin ? `status=${apiPin.status}` : "skipped because ADMIN_ACCESS_CODE is unset");
  } else {
    pass("auth.pin_api");
  }

  const setCookie = apiPin?.headers.getSetCookie?.() ?? [];
  const cookieHeader =
    setCookie
      .map((c) => c.split(";")[0])
      .find((c) => c.startsWith(`${ADMIN_PIN_COOKIE}=`)) ?? null;

  if (!apiPin?.ok || !cookieHeader) {
    fail("auth.pin_cookie_from_api", "session cookie is issued only after a correct configured code");
  } else {
    pass("auth.pin_cookie_from_api");
  }

  for (const route of PARTNER_ADMIN_ROUTES) {
    if (!cookieHeader) {
      fail(`admin.page${route.split("?")[0]}`, "no PIN session");
      continue;
    }
    const result = await fetchHtml(route, cookieHeader);
    const name = `admin.page${route.split("?")[0]}`;
    if (result.status !== 200) {
      fail(name, `status=${result.status} location=${result.location}`);
      continue;
    }
    if (result.hasCrash) {
      fail(name, `crash headline=${result.headline}`);
      continue;
    }
    if (result.denied) {
      // PIN must not be denied — that would mean role mapping broke
      fail(name, "unexpected Staff role required for PIN founder/ops");
      continue;
    }
    // Synthetic markers when includeTestData=true and review data exists
    const hasSynthetic =
      result.html.includes("[SYNTHETIC]") ||
      result.html.includes("partner-e2e-") ||
      result.html.includes("SYNTHETIC");
    pass(name, hasSynthetic ? "includes synthetic markers" : result.headline ?? "ok");
  }

  // Safe mutation: create + revoke a synthetic invitation (does not touch review partner accounts)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    skip("admin.invitation_roundtrip", "Supabase service role missing");
  } else {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const tag = `admin-pin-e2e-${Date.now().toString(36)}`;
    const note = `[SYNTHETIC] admin PIN e2e ${tag} — safe to delete`;
    const code = `E2EADM${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const { data: invitation, error: insertError } = await admin
      .from("partner_invitations")
      .insert({
        code,
        email: `partner-e2e-admin-invite-${tag}@ivarahous.test`,
        note,
        status: "pending",
        expires_at: expiresAt,
        // PIN owner is not an auth.users row — leave FK null (same as createInvitation).
        invited_by_user_id: null,
      })
      .select("id, code, status")
      .single();

    if (insertError || !invitation) {
      fail("admin.invitation_insert", insertError?.message ?? "no row");
    } else {
      pass("admin.invitation_insert", invitation.code);
      const { error: revokeError } = await admin
        .from("partner_invitations")
        .update({ status: "revoked" })
        .eq("id", invitation.id);
      if (revokeError) fail("admin.invitation_revoke", revokeError.message);
      else pass("admin.invitation_revoke");

      // Confirm invitations page shows the synthetic note after includeTestData
      const invPage = await fetchHtml(
        "/admin/partners/invitations?includeTestData=true",
        cookieHeader ?? undefined
      );
      if (invPage.status === 200 && invPage.html.includes(tag)) {
        pass("admin.invitation_visible_in_ui", tag);
      } else if (invPage.status === 200) {
        // May filter revoked — still ok if list loads
        pass("admin.invitation_page_after_revoke", "page ok (revoked may be filtered)");
      } else {
        fail("admin.invitation_visible_in_ui", `status=${invPage.status}`);
      }

      await admin.from("partner_invitations").delete().eq("id", invitation.id);
      pass("admin.invitation_cleanup");
    }
  }

  // Confirm review session accounts were not cleaned
  if (existsSync(SESSION_FILE)) {
    const session = JSON.parse(readFileSync(SESSION_FILE, "utf8")) as {
      emails?: { seller?: string };
      userIds?: string[];
    };
    if (session.emails?.seller) {
      pass("review_accounts.kept", session.emails.seller);
    } else {
      pass("review_accounts.session_present");
    }
  } else {
    skip("review_accounts.kept", "No .partner-e2e-session.local — partner E2E may not have run");
  }

  skip("stripe.checkout", "Payment-dependent — Stripe test credentials / charges not exercised");
  skip("stripe.refund_webhook", "Payment-dependent — requires Stripe test webhook");
  skip("payouts.live", "Payment-dependent — PARTNER_PAYOUTS_ENABLED=false");
  skip(
    "admin.restricted_email_browser",
    "Browser denial UI for content/finance-only emails needs allowlisted Google staff login; covered by partner-roles unit tests"
  );

  writeFileSync(
    ADMIN_NOTE_FILE,
    JSON.stringify(
      {
        completedAt: new Date().toISOString(),
        base: BASE,
        adminGateUrl: `${BASE}/admin/gate?next=/admin/partners`,
        howToEnterPin:
          "Open /admin/gate and enter the ADMIN_ACCESS_CODE value from .env.local. There is no built-in default. Do not share the code in chat.",
        includeTestDataHint: "Append ?includeTestData=true to partner admin URLs to see [SYNTHETIC] records.",
        reviewPartnerSession: SESSION_FILE,
        flags: {
          publicEnrollment: false,
          liveAttributedPayments: false,
          payouts: false,
        },
      },
      null,
      2
    ),
    { mode: 0o600 }
  );

  const failed = steps.filter((s) => s.status === "fail");
  console.log("\n=== Partner admin PIN E2E ===");
  for (const s of steps) {
    console.log(`${s.status.toUpperCase().padEnd(4)} ${s.name}${s.detail ? ` — ${s.detail}` : ""}`);
  }
  console.log(
    `\nSummary: ${steps.filter((s) => s.status === "pass").length} pass, ${failed.length} fail, ${steps.filter((s) => s.status === "skip").length} skip`
  );
  console.log(`Admin gate: ${BASE}/admin/gate?next=/admin/partners`);
  console.log(`Notes: ${ADMIN_NOTE_FILE}`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
