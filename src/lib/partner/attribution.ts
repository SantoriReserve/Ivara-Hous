import { randomUUID } from "crypto";
import { normalizeEmail } from "@/lib/auth/normalize-email";
import {
  getActiveCompensationPlan,
  getOfferById,
  getPartnerById,
  getPartnerByReferralCode,
  getPartnerLinkByCode,
} from "@/lib/partner/partner-repository";
import type { PartnerLink, PartnerRecord } from "@/lib/partner/partner-types";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const ATTR_COOKIE = "ih_partner_ref";

const DEFAULT_REFERRAL_WINDOW_DAYS = 30;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_REGEX = /^[A-Z0-9]{6,24}$/;
const PARTNER_CODE_REGEX = /^IH[A-Z0-9]{8}$/;
const LINK_CODE_REGEX = /^L[A-Z0-9]{12}$/;
const OFFER_SLUG_REGEX = /^[a-z0-9-]{1,100}$/;

export type ResolvedReferral = {
  partnerCode: string | null;
  linkCode: string | null;
  visitorKey: string | null;
  fromCookie: boolean;
};

export type ReferralClickResult =
  | {
      ok: true;
      partnerId: string;
      linkId: string | null;
      offerSlug: string | null;
      visitorKey: string;
      destinationPath: string | null;
      expiresAt: string;
      cookie: { name: string; value: string; maxAgeSeconds: number };
    }
  | { ok: false; reason: "invalid_code" | "partner_not_found" | "partner_not_eligible" };

export type AttributionMatch = {
  attributionId: string;
  partnerId: string;
  linkId: string | null;
  offerSlug: string | null;
  attributedAt: string;
  expiresAt: string;
  metadata: Record<string, unknown>;
};

export function sanitizeReferralCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return CODE_REGEX.test(code) ? code : null;
}

export function sanitizeVisitorKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim();
  return UUID_REGEX.test(key) ? key.toLowerCase() : null;
}

function classifyCode(
  code: string | null
): { partnerCode: string | null; linkCode: string | null } {
  if (!code) return { partnerCode: null, linkCode: null };
  if (PARTNER_CODE_REGEX.test(code)) return { partnerCode: code, linkCode: null };
  if (LINK_CODE_REGEX.test(code)) return { partnerCode: null, linkCode: code };
  return { partnerCode: null, linkCode: null };
}

export function serializeAttributionCookie(visitorKey: string, partnerCode: string): string {
  return `${visitorKey}.${partnerCode}`;
}

export function parseAttributionCookie(
  value: string | null | undefined
): { visitorKey: string; partnerCode: string } | null {
  if (!value) return null;
  const [rawKey, rawCode] = value.split(".");
  const visitorKey = sanitizeVisitorKey(rawKey);
  const partnerCode = sanitizeReferralCode(rawCode);
  return visitorKey && partnerCode ? { visitorKey, partnerCode } : null;
}

export function getAttributionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function readCookieFromHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return null;
}

/**
 * Reads a referral code from `?ref=` and the visitor/partner from the server-set cookie.
 * A fresh `ref` takes precedence over the cookie's partner.
 */
export function resolveReferralFromRequest(request: Request): ResolvedReferral {
  let queryCode: string | null = null;
  try {
    queryCode = sanitizeReferralCode(new URL(request.url).searchParams.get("ref"));
  } catch {
    queryCode = null;
  }

  const cookie = parseAttributionCookie(
    readCookieFromHeader(request.headers.get("cookie"), ATTR_COOKIE)
  );

  if (queryCode) {
    return {
      ...classifyCode(queryCode),
      visitorKey: cookie?.visitorKey ?? null,
      fromCookie: false,
    };
  }

  if (cookie) {
    return {
      partnerCode: cookie.partnerCode,
      linkCode: null,
      visitorKey: cookie.visitorKey,
      fromCookie: true,
    };
  }

  return { partnerCode: null, linkCode: null, visitorKey: null, fromCookie: false };
}

async function getReferralWindowDays(): Promise<number> {
  const plan = await getActiveCompensationPlan();
  return plan?.referralWindowDays && plan.referralWindowDays > 0
    ? plan.referralWindowDays
    : DEFAULT_REFERRAL_WINDOW_DAYS;
}

function isPartnerAttributable(partner: PartnerRecord): boolean {
  return (
    partner.salesEligible &&
    partner.accountStatus !== "restricted" &&
    partner.accountStatus !== "closed"
  );
}

function mapAttributionRow(row: Record<string, unknown>): AttributionMatch {
  return {
    attributionId: row.id as string,
    partnerId: row.partner_id as string,
    linkId: (row.link_id as string | null) ?? null,
    offerSlug: (row.offer_slug as string | null) ?? null,
    attributedAt: row.attributed_at as string,
    expiresAt: row.expires_at as string,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
  };
}

/**
 * Records a server-side referral click: logs the event, supersedes older attributions for the
 * same visitor, and returns the cookie the route handler should set.
 */
export async function applyReferralClick(input: {
  partnerCode?: string | null;
  linkCode?: string | null;
  visitorKey?: string | null;
  path?: string | null;
  utm?: Record<string, string>;
}): Promise<ReferralClickResult> {
  const linkCode = sanitizeReferralCode(input.linkCode);
  const partnerCode = sanitizeReferralCode(input.partnerCode);
  if (!linkCode && !partnerCode) {
    return { ok: false, reason: "invalid_code" };
  }

  let link: PartnerLink | null = null;
  let partner: PartnerRecord | null = null;

  if (linkCode) {
    link = await getPartnerLinkByCode(linkCode);
    if (!link || !link.isActive) {
      return { ok: false, reason: "partner_not_found" };
    }
    partner = await getPartnerById(link.partnerId);
  } else if (partnerCode) {
    partner = await getPartnerByReferralCode(partnerCode);
  }

  if (!partner) {
    return { ok: false, reason: "partner_not_found" };
  }
  if (!isPartnerAttributable(partner)) {
    return { ok: false, reason: "partner_not_eligible" };
  }

  const offerSlug = link?.offerId ? ((await getOfferById(link.offerId))?.slug ?? null) : null;
  const windowDays = await getReferralWindowDays();
  const visitorKey = sanitizeVisitorKey(input.visitorKey) ?? randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + windowDays * 86_400_000).toISOString();
  const nowIso = now.toISOString();
  const supabase = getSupabaseAdmin();

  const { data: activeRows, error: activeError } = await supabase
    .from("partner_attributions")
    .select("id, partner_id, offer_slug")
    .eq("visitor_key", visitorKey)
    .eq("status", "active")
    .gt("expires_at", nowIso);

  if (activeError) {
    throw new Error(`Failed to load attributions: ${activeError.message}`);
  }

  const sameTarget = (activeRows ?? []).find(
    (row) => row.partner_id === partner.id && (row.offer_slug ?? null) === offerSlug
  );
  const toSupersede = (activeRows ?? []).filter((row) => row !== sameTarget).map((row) => row.id);

  if (toSupersede.length > 0) {
    const { error } = await supabase
      .from("partner_attributions")
      .update({ status: "superseded", updated_at: nowIso })
      .in("id", toSupersede);
    if (error) {
      throw new Error(`Failed to supersede attributions: ${error.message}`);
    }
  }

  if (sameTarget) {
    const { error } = await supabase
      .from("partner_attributions")
      .update({
        attributed_at: nowIso,
        expires_at: expiresAt,
        link_id: link?.id ?? null,
        updated_at: nowIso,
      })
      .eq("id", sameTarget.id);
    if (error) {
      throw new Error(`Failed to refresh attribution: ${error.message}`);
    }
  } else {
    const { error } = await supabase.from("partner_attributions").insert({
      partner_id: partner.id,
      link_id: link?.id ?? null,
      offer_slug: offerSlug,
      visitor_key: visitorKey,
      source: link ? "referral_link" : "partner_code",
      attributed_at: nowIso,
      expires_at: expiresAt,
    });
    if (error) {
      throw new Error(`Failed to create attribution: ${error.message}`);
    }
  }

  const { error: eventError } = await supabase.from("partner_referral_events").insert({
    partner_id: partner.id,
    link_id: link?.id ?? null,
    offer_slug: offerSlug,
    visitor_key: visitorKey,
    landing_path: input.path?.slice(0, 500) ?? null,
    utm: input.utm ?? {},
  });
  if (eventError) {
    console.error("[attribution] Failed to log referral event:", eventError.message);
  }

  if (link) {
    const { error } = await supabase
      .from("partner_links")
      .update({ click_count: link.clickCount + 1, updated_at: nowIso })
      .eq("id", link.id);
    if (error) {
      console.error("[attribution] Failed to bump click count:", error.message);
    }
  }

  return {
    ok: true,
    partnerId: partner.id,
    linkId: link?.id ?? null,
    offerSlug,
    visitorKey,
    destinationPath: link?.destinationPath ?? null,
    expiresAt,
    cookie: {
      name: ATTR_COOKIE,
      value: serializeAttributionCookie(visitorKey, partner.referralCode),
      maxAgeSeconds: windowDays * 86_400,
    },
  };
}

/** Last eligible attribution inside the referral window, matched by server-recorded visitor or email. */
export async function getActiveAttributionForCheckout(params: {
  email?: string | null;
  visitorKey?: string | null;
  offerSlug: string;
  at?: Date;
}): Promise<AttributionMatch | null> {
  if (!OFFER_SLUG_REGEX.test(params.offerSlug)) {
    return null;
  }

  const visitorKey = sanitizeVisitorKey(params.visitorKey);
  const email = params.email ? normalizeEmail(params.email) : null;
  if (!visitorKey && !email) {
    return null;
  }

  const reference = params.at ?? new Date();
  const windowDays = await getReferralWindowDays();
  const windowStart = new Date(reference.getTime() - windowDays * 86_400_000).toISOString();

  const findLatest = async (column: "visitor_key" | "customer_email", value: string) => {
    const { data, error } = await getSupabaseAdmin()
      .from("partner_attributions")
      .select("*")
      .eq(column, value)
      .eq("status", "active")
      .gt("expires_at", reference.toISOString())
      .lte("attributed_at", reference.toISOString())
      .gte("attributed_at", windowStart)
      .or(`offer_slug.is.null,offer_slug.eq.${params.offerSlug}`)
      .order("attributed_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to load attribution: ${error.message}`);
    }
    return data ? mapAttributionRow(data as Record<string, unknown>) : null;
  };

  const matches = (
    await Promise.all([
      visitorKey ? findLatest("visitor_key", visitorKey) : null,
      email ? findLatest("customer_email", email) : null,
    ])
  ).filter((match): match is AttributionMatch => match !== null);

  if (matches.length === 0) {
    return null;
  }

  return matches.sort((a, b) => Date.parse(b.attributedAt) - Date.parse(a.attributedAt))[0]!;
}

/**
 * Freezes attribution onto the purchase row. Only server-recorded attributions count;
 * a client-supplied referral code is stored for audit but never creates attribution.
 */
export async function snapshotAttributionOnPurchase(params: {
  purchaseId: string;
  customerEmail: string;
  customerUserId?: string | null;
  visitorKey?: string | null;
  offerSlug: string;
  purchasedAt?: string | null;
  claimedReferralCode?: string | null;
}): Promise<{ attributionId: string; partnerId: string } | null> {
  const supabase = getSupabaseAdmin();

  const { data: purchase, error: purchaseError } = await supabase
    .from("purchases")
    .select("id, attributed_partner_id, partner_attribution_id")
    .eq("id", params.purchaseId)
    .maybeSingle();

  if (purchaseError) {
    throw new Error(`Failed to load purchase for attribution: ${purchaseError.message}`);
  }
  if (!purchase) {
    return null;
  }

  if (purchase.attributed_partner_id && purchase.partner_attribution_id) {
    return {
      attributionId: purchase.partner_attribution_id as string,
      partnerId: purchase.attributed_partner_id as string,
    };
  }

  const purchasedAt = params.purchasedAt ? new Date(params.purchasedAt) : new Date();
  const match = await getActiveAttributionForCheckout({
    email: params.customerEmail,
    visitorKey: params.visitorKey,
    offerSlug: params.offerSlug,
    at: Number.isNaN(purchasedAt.getTime()) ? new Date() : purchasedAt,
  });

  if (!match) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const claimedCode = sanitizeReferralCode(params.claimedReferralCode);

  const { data: claimed, error: claimError } = await supabase
    .from("purchases")
    .update({ partner_attribution_id: match.attributionId, attributed_partner_id: match.partnerId })
    .eq("id", params.purchaseId)
    .is("attributed_partner_id", null)
    .select("id");

  if (claimError) {
    throw new Error(`Failed to snapshot attribution: ${claimError.message}`);
  }
  if ((claimed ?? []).length === 0) {
    return null;
  }

  const { error: attributionError } = await supabase
    .from("partner_attributions")
    .update({
      customer_email: normalizeEmail(params.customerEmail),
      customer_user_id: params.customerUserId ?? null,
      purchase_id: params.purchaseId,
      metadata: claimedCode ? { ...match.metadata, claimedReferralCode: claimedCode } : match.metadata,
      updated_at: nowIso,
    })
    .eq("id", match.attributionId)
    .is("purchase_id", null);

  if (attributionError) {
    console.error("[attribution] Failed to annotate attribution:", attributionError.message);
  }

  return { attributionId: match.attributionId, partnerId: match.partnerId };
}
