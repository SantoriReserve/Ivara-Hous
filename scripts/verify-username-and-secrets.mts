/**
 * Verifies username storage, personalized-link attribution, invitation separation,
 * rotates the exposed synthetic review password, and checks credential forms.
 * Does not print passwords, tokens, or other secrets.
 *
 *   npx tsx scripts/verify-username-and-secrets.mts
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { chromium, request as playwrightRequest } from "playwright";
import { randomBytes } from "crypto";
import { chmodSync, readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { join } from "path";

config({ path: ".env.local", quiet: true });

const BASE = "http://localhost:3000";
const SESSION_PATH = ".partner-e2e-session.local";
const CANARY = "CanaryOnly-4e9c1b";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

type Row = { name: string; status: "pass" | "fail" | "skip"; detail: string };
const rows: Row[] = [];
function record(name: string, status: Row["status"], detail: string) {
  rows.push({ name, status, detail });
  console.log(`${status.toUpperCase()} ${name}: ${detail}`);
}

const session = JSON.parse(readFileSync(SESSION_PATH, "utf8")) as {
  password: string;
  emails: { seller: string };
  partnerIds: { seller: string; unrelated: string };
  referralCode: string;
  userIds: string[];
};
const oldPassword = session.password;

function assertFlags() {
  const bad = [
    ["PARTNER_PUBLIC_ENROLLMENT_ENABLED", "true"],
    ["PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED", "true"],
    ["PARTNER_PAYOUTS_ENABLED", "true"],
  ].filter(([key, value]) => process.env[key] === value);
  record(
    "private launch flags",
    bad.length ? "fail" : "pass",
    bad.length ? bad.map(([key]) => key).join(", ") : "Public enrollment, live charges, and payouts are off."
  );
}

async function passwordGrant(email: string, password: string) {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = (await response.json().catch(() => ({}))) as { refresh_token?: string };
  return { ok: response.ok, refresh: body.refresh_token ?? "" };
}

async function rotatePassword() {
  const nextPassword = `Rv2-${randomBytes(24).toString("base64url")}`;
  const before = await passwordGrant(session.emails.seller, oldPassword);
  record(
    "old password still signed in before rotation",
    before.ok ? "pass" : "fail",
    before.ok ? "Captured a session to invalidate." : "Could not sign in with the current review password."
  );

  const admin = createClient(url, service, { auth: { persistSession: false } });
  let updated = 0;
  for (const id of session.userIds) {
    if (typeof id !== "string" || id.length < 32) continue;
    const result = await admin.auth.admin.updateUserById(id, { password: nextPassword });
    if (result.error) {
      record("password rotation", "fail", `One review user could not be updated (${result.error.message}).`);
      return;
    }
    updated += 1;
    const logout = await fetch(`${url}/auth/v1/admin/users/${id}/logout`, {
      method: "POST",
      headers: { apikey: service, Authorization: `Bearer ${service}` },
    });
    if (!logout.ok && logout.status !== 404) {
      record("session logout endpoint", "fail", `Unexpected status ${logout.status}.`);
    }
  }
  record("password rotation", "pass", `Replacement password stored for ${updated} review users.`);

  session.password = nextPassword;
  writeFileSync(SESSION_PATH, JSON.stringify(session, null, 2) + "\n");
  chmodSync(SESSION_PATH, 0o600);

  const oldAgain = await passwordGrant(session.emails.seller, oldPassword);
  record(
    "old password rejected",
    oldAgain.ok ? "fail" : "pass",
    oldAgain.ok ? "The previous password still works." : "The previous password no longer signs in."
  );

  if (before.refresh) {
    const refresh = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: before.refresh }),
    });
    record(
      "old session invalidated",
      refresh.ok ? "fail" : "pass",
      refresh.ok ? "The previous refresh token still works." : "The previous refresh token was rejected."
    );
  }

  const fresh = await passwordGrant(session.emails.seller, nextPassword);
  record(
    "replacement password",
    fresh.ok ? "pass" : "fail",
    fresh.ok ? "The seller review account signs in with the replacement password." : "The replacement password did not sign in."
  );
}

async function verifySchema() {
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const column = await admin.from("partners").select("id, username, referral_code, sponsor_partner_id").eq("id", session.partnerIds.seller).maybeSingle();
  record(
    "username column",
    column.error ? "fail" : "pass",
    column.error ? column.error.message : "partners.username is readable."
  );
  if (column.error) return null;

  const history = await admin.from("partner_username_history").select("id").limit(1);
  record(
    "username history table",
    history.error ? "fail" : "pass",
    history.error ? history.error.message : "partner_username_history is readable."
  );

  const sellerBefore = column.data;
  const stamp = Date.now().toString(36).slice(-5);
  const blocked = `blocked-${stamp}`;
  const historyInsert = await admin.from("partner_username_history").insert({
    partner_id: session.partnerIds.unrelated,
    username: blocked,
  });
  const hijack = await admin.from("partners").update({ username: blocked }).eq("id", session.partnerIds.seller);
  record(
    "retired-name database lock",
    hijack.error ? "pass" : "fail",
    hijack.error ? "Another partner cannot claim a retired username." : "The database accepted a retired username."
  );
  await admin.from("partner_username_history").delete().eq("username", blocked);
  if (!hijack.error) {
    await admin.from("partners").update({ username: sellerBefore?.username ?? null }).eq("id", session.partnerIds.seller);
  }

  const mixed = `Case-${stamp}`;
  const lower = mixed.toLowerCase();
  const first = await admin.from("partners").update({ username: mixed }).eq("id", session.partnerIds.seller);
  const second = await admin.from("partners").update({ username: lower }).eq("id", session.partnerIds.unrelated);
  record(
    "case-insensitive uniqueness",
    first.error || second.error ? "pass" : "fail",
    second.error ? "A different-case duplicate was rejected." : "A different-case duplicate was accepted."
  );
  await admin.from("partners").update({ username: sellerBefore?.username ?? null }).eq("id", session.partnerIds.seller);
  if (!second.error) {
    await admin.from("partners").update({ username: null }).eq("id", session.partnerIds.unrelated);
  }

  const takenName = `taken-${stamp}`;
  await admin.from("partners").update({ username: takenName }).eq("id", session.partnerIds.unrelated);
  const duplicate = await admin.from("partners").update({ username: takenName }).eq("id", session.partnerIds.seller);
  record(
    "exact uniqueness",
    duplicate.error ? "pass" : "fail",
    duplicate.error ? "The same username cannot be saved twice." : "A duplicate username was saved."
  );

  const restored = await admin
    .from("partners")
    .select("referral_code, sponsor_partner_id")
    .eq("id", session.partnerIds.seller)
    .single();
  record(
    "identity unchanged by username tests",
    restored.data?.referral_code === sellerBefore?.referral_code &&
      restored.data?.sponsor_partner_id === sellerBefore?.sponsor_partner_id
      ? "pass"
      : "fail",
    "Referral code and sponsor were compared after the database checks."
  );

  return { takenName, sellerBefore };
}

async function uiAndLinks(takenName: string) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.log("PAGEERROR", error.message.slice(0, 180)));
  await page.goto(`${BASE}/partners/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector('form[data-hydrated="true"]', { timeout: 90000 });
  await page.fill('input[name="email"]', session.emails.seller);
  await page.fill('input[name="password"]', session.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/partners\/(dashboard|onboarding)/, { timeout: 30000 });
  record("seller signs in", page.url().includes("/partners/") ? "pass" : "fail", new URL(page.url()).pathname);

  await page.goto(`${BASE}/partners/dashboard/settings`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector('form[data-hydrated="true"]', { timeout: 30000 });
  const field = page.locator('input[name="username"]');
  await field.fill("admin");
  const reserved = page.getByRole("status").filter({ hasText: "That username is reserved." });
  await reserved.waitFor({ timeout: 10000 });
  record("reserved username feedback", "pass", "The settings field rejected a reserved name.");

  await field.fill(takenName);
  await page.getByRole("button", { name: /save username/i }).click();
  const taken = page.getByRole("alert").filter({ hasText: "That username is already taken." });
  const takenShown = await taken.waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
  record("taken username save", takenShown ? "pass" : "fail", takenShown ? "The server rejected a username owned by another partner." : "No taken-username error appeared.");

  const first = "review-seller-old";
  const current = "review-seller";
  await field.fill(first);
  await page.getByText(/looks available/i).waitFor({ timeout: 10000 });
  record("availability feedback", "pass", "The field says the handle looks available before saving.");
  await page.getByRole("button", { name: /save username/i }).click();
  const saved = await page.getByText(/Username saved/i).textContent({ timeout: 30000 }).catch(() => "");
  record("save username", /Username saved/i.test(saved ?? "") ? "pass" : "fail", (saved ?? "").slice(0, 140) || "Username was not saved.");

  await field.fill(current);
  await page.getByRole("button", { name: /save username/i }).click();
  const changed = await page.getByText(/Username saved/i).textContent({ timeout: 30000 }).catch(() => "");
  record("change username", /Username saved/i.test(changed ?? "") ? "pass" : "fail", (changed ?? "").slice(0, 140) || "Username was not changed.");
  await page.close();

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const seller = await admin.from("partners").select("username, referral_code, sponsor_partner_id").eq("id", session.partnerIds.seller).single();
  record(
    "saved username and identity",
    seller.data?.username === current && seller.data.referral_code === session.referralCode ? "pass" : "fail",
    seller.data?.username === current ? "Current handle is review-seller and the referral code is unchanged." : "The saved handle or referral code did not match."
  );
  await admin.from("partners").update({ username: null }).eq("id", session.partnerIds.unrelated).eq("username", takenName);

  const api = await playwrightRequest.newContext();
  const retired = await api.get(`${BASE}/r/${first}/creator-system`, { maxRedirects: 0 });
  const retiredLocation = retired.headers().location ?? "";
  record(
    "retired username redirect",
    retired.status() === 302 && retiredLocation.includes(`/r/${current}/creator-system`) ? "pass" : "fail",
    retired.status() === 302 ? "The old handle redirects to the current handle." : `Status ${retired.status()}.`
  );

  async function follow(path: string) {
    const response = await api.get(`${BASE}${path}`, { maxRedirects: 5 });
    return { status: response.status(), url: response.url(), cookie: response.headers()["set-cookie"] ?? "" };
  }

  for (const segment of ["creator-system", "travel", "business"] as const) {
    const followed = await follow(`/r/${current}/${segment}`);
    const events = await admin
      .from("partner_referral_events")
      .select("partner_id, landing_path")
      .eq("partner_id", session.partnerIds.seller)
      .ilike("landing_path", `%/${current}/${segment}%`)
      .limit(1);
    record(
      `${segment} attribution`,
      followed.status < 400 && !followed.url.endsWith("/") && (events.data?.length ?? 0) > 0 ? "pass" : "fail",
      (events.data?.length ?? 0) > 0 ? "The visit was stored for the seller." : "No referral event was stored for the seller."
    );
  }

  const travelEmail = `synthetic-traveler-${Date.now()}@ivarahous.test`;
  const travelPage = await browser.newPage();
  await travelPage.goto(`${BASE}/r/${current}/travel`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await travelPage.waitForSelector('form[data-hydrated="true"]', { timeout: 90000 });
  await travelPage.fill('input[name="travelerName"]', "[SYNTHETIC] Traveler");
  await travelPage.fill('input[name="travelerEmail"]', travelEmail);
  await travelPage.fill('input[name="destination"]', "Lisbon");
  await travelPage.getByRole("checkbox").check();
  await travelPage.getByRole("button", { name: /send/i }).click();
  const travelThanks = await travelPage.getByRole("heading", { name: /thank you/i }).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
  const travelRow = await admin.from("partner_travel_introductions").select("partner_id").eq("traveler_email", travelEmail).maybeSingle();
  record(
    "travel inquiry attribution",
    travelThanks && travelRow.data?.partner_id === session.partnerIds.seller ? "pass" : "fail",
    travelRow.data?.partner_id === session.partnerIds.seller ? "The travel inquiry belongs to the seller." : "The travel inquiry was missing or attributed elsewhere."
  );
  await travelPage.close();

  const prospectEmail = `synthetic-prospect-${Date.now()}@ivarahous.test`;
  const businessPage = await browser.newPage();
  await businessPage.goto(`${BASE}/r/${current}/business`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await businessPage.waitForSelector('form[data-hydrated="true"]', { timeout: 90000 });
  await businessPage.fill('input[name="companyName"]', "[SYNTHETIC] House");
  await businessPage.fill('input[name="contactName"]', "[SYNTHETIC] Prospect");
  await businessPage.fill('input[name="contactEmail"]', prospectEmail);
  await businessPage.getByRole("checkbox").check();
  await businessPage.getByRole("button", { name: /send/i }).click();
  const businessThanks = await businessPage.getByRole("heading", { name: /thank you/i }).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
  const businessRow = await admin.from("partner_opportunities").select("partner_id").eq("contact_email", prospectEmail).maybeSingle();
  record(
    "hospitality inquiry attribution",
    businessThanks && businessRow.data?.partner_id === session.partnerIds.seller ? "pass" : "fail",
    businessRow.data?.partner_id === session.partnerIds.seller ? "The hospitality inquiry belongs to the seller." : "The hospitality inquiry was missing or attributed elsewhere."
  );
  await businessPage.close();

  const join = await api.get(`${BASE}/join/${current}`, { maxRedirects: 0 });
  const joinHtml = await join.text();
  const joinCookie = join.headers()["set-cookie"] ?? "";
  const since = new Date(Date.now() - 60_000).toISOString();
  const joinEvents = await admin
    .from("partner_referral_events")
    .select("id")
    .gte("created_at", since)
    .ilike("landing_path", "%/join/%");
  record(
    "invitation link separation",
    join.status() === 200 &&
      !joinCookie.includes("ih_partner_ref") &&
      !joinHtml.includes(session.emails.seller) &&
      (joinEvents.data?.length ?? 0) === 0
      ? "pass"
      : "fail",
    "The invitation page does not set a customer cookie, show the partner email, or record a referral."
  );

  const register = await browser.newPage();
  await register.goto(`${BASE}/partners/register?from=partner-link`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await register.waitForSelector('form[data-hydrated="true"]', { timeout: 30000 });
  const joinEmail = `synthetic-join-${Date.now()}@ivarahous.test`;
  const code = register.locator('input[name="invitationCode"]');
  if (await code.count()) await code.fill("NOTREALCODE");
  await register.fill('input[name="fullName"]', "[SYNTHETIC] Join");
  await register.fill('input[name="email"]', joinEmail);
  await register.fill('input[name="password"]', "Temporary-pass-123");
  await register.fill('input[name="confirmPassword"]', "Temporary-pass-123");
  await register.getByRole("button", { name: /create partner account/i }).click();
  const blockedText = await register
    .getByText(/invitation code is required|isn't valid/i)
    .textContent({ timeout: 20000 })
    .catch(() => "");
  const created = await admin.from("partners").select("id").eq("email", joinEmail).maybeSingle();
  record(
    "invitation still required",
    /invitation code is required|isn't valid/i.test(blockedText ?? "") && !created.data ? "pass" : "fail",
    created.data ? "A username link created an account without a valid invitation." : (blockedText ?? "").slice(0, 140) || "Registration did not reject the missing invitation."
  );
  await register.close();
  await api.dispose();
  await browser.close();
}

async function verifyForms() {
  const pages = [
    "/partners/login",
    "/partners/register",
    "/login",
    "/login/forgot-password",
    "/login/reset-password",
    "/admin/gate",
    "/claim",
  ];
  for (const path of pages) {
    const html = await fetch(`${BASE}${path}`, { redirect: "manual" }).then((response) => response.text());
    if (!/type="password"|name="password"|forgot-password/.test(html) && !path.includes("forgot") && !path.includes("gate")) {
      record(`form markup ${path}`, "skip", "No password form in the initial HTML.");
      continue;
    }
    const hasPassword = html.includes('type="password"') || path.includes("forgot") || path.includes("gate");
    const safe = html.includes('method="post"') && html.includes('action="/api/forms/native-post"');
    record(
      `form markup ${path}`,
      hasPassword && safe ? "pass" : hasPassword ? "fail" : "skip",
      !hasPassword
        ? "No password form is rendered until that page has its required session."
        : safe
          ? "The initial HTML posts credentials away from the page URL."
          : "The initial HTML can still submit credentials to the page URL."
    );
  }
  const resetSource = readFileSync("src/components/auth/ResetPasswordForm.tsx", "utf8");
  const claimSource = readFileSync("src/components/auth/PasswordAuthForm.tsx", "utf8");
  record(
    "reset and claim form source",
    resetSource.includes('action="/api/forms/native-post"') && claimSource.includes('action="/api/forms/native-post"')
      ? "pass"
      : "fail",
    "Reset and account-creation forms post to the credential sink before JavaScript runs."
  );

  const browser = await chromium.launch();
  const context = await browser.newContext({ javaScriptEnabled: false });
  const targets = ["/partners/login", "/login", "/partners/register", "/login/forgot-password", "/admin/gate"];
  for (const path of targets) {
    const page = await context.newPage();
    try {
      await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    } catch {
      record(`pre-javascript ${path}`, "fail", "The page did not load.");
      await page.close();
      continue;
    }
    const password = page.locator('input[type="password"]');
    const email = page.locator('input[type="email"]');
    if (await password.count()) await password.first().fill(CANARY);
    if (await email.count()) await email.first().fill("canary@ivarahous.test");
    const button = page.locator('button[type="submit"]');
    if (!(await button.count())) {
      record(`pre-javascript ${path}`, "skip", "No submit button.");
      continue;
    }
    await Promise.all([
      page.waitForLoadState("domcontentloaded"),
      button.first().click({ noWaitAfter: true }).catch(() => undefined),
    ]);
    const landed = page.url();
    record(
      `pre-javascript ${path}`,
      landed.includes(CANARY) ? "fail" : "pass",
      landed.includes(CANARY) ? "The canary appeared in the URL." : "The canary stayed out of the URL."
    );
    await page.close();
  }
  await browser.close();
}

function walk(dir: string, out: string[]) {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry === "node_modules" || entry === ".git" || entry === ".next") continue;
    const path = join(dir, entry);
    let info;
    try {
      info = statSync(path);
    } catch {
      continue;
    }
    if (info.isDirectory()) walk(path, out);
    else if (info.size < 20_000_000 && /\.(txt|log|json|jsonl|md|mts|ts|tsx)$/.test(entry)) out.push(path);
  }
}

function scanAndRedact() {
  const files: string[] = [];
  walk("/Users/anyjazmin/.cursor/projects/Users-anyjazmin-Ivara-Hous/terminals", files);
  walk("/Users/anyjazmin/.cursor/projects/Users-anyjazmin-Ivara-Hous/agent-transcripts", files);
  const staticSecrets = [
    { label: "service role key", value: service },
    { label: "admin access code", value: process.env.ADMIN_ACCESS_CODE ?? "" },
    { label: "stripe secret", value: process.env.STRIPE_SECRET_KEY ?? "" },
  ].filter((secret) => secret.value.length >= 8);

  const exposedPasswords = new Set<string>();
  const texts = new Map<string, string>();
  for (const file of files) {
    let text = "";
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    texts.set(file, text);
    for (const match of text.matchAll(/[?&]password=([^&\s"'<>]+)/gi)) {
      const encoded = match[1];
      if (!encoded || encoded === "[redacted]") continue;
      exposedPasswords.add(encoded);
      try {
        exposedPasswords.add(decodeURIComponent(encoded));
      } catch {
        exposedPasswords.add(encoded);
      }
    }
  }

  const otherHits = new Set<string>();
  let passwordFiles = 0;
  for (const text of texts.values()) {
    if ([...exposedPasswords].some((secret) => secret.length >= 8 && text.includes(secret))) passwordFiles += 1;
    for (const secret of staticSecrets) {
      if (text.includes(secret.value)) otherHits.add(secret.label);
    }
  }
  record(
    "exposure scope",
    "pass",
    exposedPasswords.size
      ? `A review password appeared in a URL query in local logs (${passwordFiles} file(s)). ${
          otherHits.size
            ? `Scanned logs also contained: ${[...otherHits].join(", ")}.`
            : "No service-role key, admin access code, or Stripe secret was found in those logs."
        }`
      : "No password query string was found in the scanned local logs."
  );

  let redacted = 0;
  for (const [file, text] of texts) {
    let next = text.replace(/([?&]password=)[^&\s"'<>]+/gi, "$1[redacted]");
    for (const secret of exposedPasswords) {
      if (secret.length >= 8 && secret !== "[redacted]") next = next.split(secret).join("[redacted]");
    }
    if (next !== text) {
      writeFileSync(file, next);
      redacted += 1;
    }
  }
  record(
    "log redaction",
    redacted ? "pass" : "skip",
    redacted ? `Removed exposed password query values from ${redacted} file(s).` : "Nothing to redact."
  );

  const devLog = "/Users/anyjazmin/.cursor/projects/Users-anyjazmin-Ivara-Hous/terminals/558982.txt";
  let devText = "";
  try {
    devText = readFileSync(devLog, "utf8");
  } catch {
    devText = "";
  }
  record(
    "canary absent from dev log",
    devText.includes(CANARY) ? "fail" : "pass",
    devText.includes(CANARY) ? "A form submission wrote the canary into the dev log." : "The dev log does not contain the canary."
  );
}

async function listMissingResources() {
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const resources = await admin.from("partner_resources").select("title, summary, asset_url, body_markdown").eq("is_active", true);
  const offers = await admin.from("partner_offers").select("title, resources_json, approved_claims").eq("is_active", true);
  console.log("\nMISSING RESOURCES");
  for (const resource of resources.data ?? []) {
    if (!resource.asset_url) {
      console.log(`- ${resource.title}: ${resource.summary}`);
    }
  }
  for (const offer of offers.data ?? []) {
    const files = Array.isArray(offer.resources_json) ? offer.resources_json.length : 0;
    if (!files) console.log(`- Offer assets for ${offer.title}: no downloadable file is attached.`);
  }
}

async function main() {
  if (!url || !anon || !service) {
    record("configuration", "fail", "Supabase environment is incomplete.");
    process.exit(1);
  }
  assertFlags();
  if (process.env.SKIP_ROTATE === "1") {
    record("password rotation", "skip", "Rotation already completed in this session.");
  } else {
    await rotatePassword();
  }
  const schema = await verifySchema();
  if (schema) await uiAndLinks(schema.takenName);
  await verifyForms();
  scanAndRedact();
  await listMissingResources();
  const failed = rows.filter((row) => row.status === "fail");
  console.log(`\n${rows.filter((row) => row.status === "pass").length} passed, ${failed.length} failed, ${rows.filter((row) => row.status === "skip").length} skipped`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Verification failed");
  try {
    scanAndRedact();
  } catch {
    console.error("Log redaction failed");
  }
  process.exit(1);
});
