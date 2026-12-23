export const ADMIN_PIN_COOKIE = "ivara_admin_pin";
export const ADMIN_PIN_MAX_AGE_SEC = 60 * 60 * 24 * 30;
export const PIN_FAILURE_LIMIT = 5;
export const PIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;

type FailureBucket = { count: number; resetAt: number };

const failureBuckets = new Map<string, FailureBucket>();

/** Non-empty ADMIN_ACCESS_CODE, or null. There is no built-in default. */
export function getAdminAccessCode(): string | null {
  const raw = process.env.ADMIN_ACCESS_CODE;
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isAdminPinConfigured(): boolean {
  return getAdminAccessCode() !== null;
}

/** Constant-time compare that runs in Node and in Edge middleware (no node:crypto). */
function timingSafeStringEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  const length = Math.max(leftBytes.length, rightBytes.length);
  let diff = leftBytes.length === rightBytes.length ? 0 : 1;
  for (let index = 0; index < length; index += 1) {
    diff |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
  }
  return diff === 0;
}

/** False when the code is missing, blank, or does not match. Never falls back to a default. */
export function verifyAdminAccessCode(code: string): boolean {
  const expected = getAdminAccessCode();
  if (!expected) {
    return false;
  }
  return timingSafeStringEqual(code.trim(), expected);
}

async function getPinSecret(): Promise<string> {
  const secret = process.env.ADMIN_PIN_SECRET?.trim() || "";
  if (!secret) {
    throw new Error("Admin PIN session secret is not configured.");
  }
  return secret;
}

async function signPayload(payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(await getPinSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function createPinSessionToken(): Promise<string> {
  const issuedAt = Date.now().toString();
  const nonce = crypto.randomUUID();
  const signature = await signPayload(`${issuedAt}.${nonce}`);
  return `${issuedAt}.${nonce}.${signature}`;
}

export async function verifyPinSessionToken(token: string, now = Date.now()): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return false;
  }
  const [issuedAt, nonce, signature] = parts;
  if (!issuedAt || !nonce || !signature) {
    return false;
  }

  const issuedMs = Number(issuedAt);
  if (!Number.isFinite(issuedMs)) {
    return false;
  }

  const ageMs = now - issuedMs;
  if (ageMs < 0 || ageMs > ADMIN_PIN_MAX_AGE_SEC * 1000) {
    return false;
  }

  let expected: string;
  try {
    expected = await signPayload(`${issuedAt}.${nonce}`);
  } catch {
    return false;
  }
  return timingSafeStringEqual(signature, expected);
}

export function adminPinCookieOptions(token: string) {
  return {
    name: ADMIN_PIN_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: ADMIN_PIN_MAX_AGE_SEC,
    path: "/",
  };
}

export function resetPinRateLimiter(): void {
  failureBuckets.clear();
}

export function getPinRateLimit(
  clientKey: string,
  now = Date.now()
): { limited: boolean; retryAfterSec: number } {
  const bucket = failureBuckets.get(clientKey);
  if (!bucket || now >= bucket.resetAt || bucket.count < PIN_FAILURE_LIMIT) {
    return { limited: false, retryAfterSec: 0 };
  }
  return { limited: true, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
}

export function recordPinFailure(
  clientKey: string,
  now = Date.now()
): { limited: boolean; retryAfterSec: number } {
  const existing = failureBuckets.get(clientKey);
  if (!existing || now >= existing.resetAt) {
    failureBuckets.set(clientKey, { count: 1, resetAt: now + PIN_FAILURE_WINDOW_MS });
    return { limited: false, retryAfterSec: 0 };
  }
  existing.count += 1;
  return getPinRateLimit(clientKey, now);
}

export function clearPinFailures(clientKey: string): void {
  failureBuckets.delete(clientKey);
}

export type PinAttemptDecision =
  | { ok: true }
  | { ok: false; status: 401 | 429 | 503; error: string; retryAfterSec?: number };

/**
 * Fail closed: missing configuration and wrong codes never succeed.
 * Too many failures from the same client are rejected before a new session can be issued.
 */
export function evaluatePinAttempt(input: {
  code: string;
  clientKey: string;
  now?: number;
}): PinAttemptDecision {
  const now = input.now ?? Date.now();
  const limited = getPinRateLimit(input.clientKey, now);
  if (limited.limited) {
    return {
      ok: false,
      status: 429,
      error: "Too many attempts. Try again later.",
      retryAfterSec: limited.retryAfterSec,
    };
  }

  if (!isAdminPinConfigured()) {
    recordPinFailure(input.clientKey, now);
    return { ok: false, status: 503, error: "Admin access is not configured." };
  }

  if (!verifyAdminAccessCode(input.code)) {
    const next = recordPinFailure(input.clientKey, now);
    if (next.limited) {
      return {
        ok: false,
        status: 429,
        error: "Too many attempts. Try again later.",
        retryAfterSec: next.retryAfterSec,
      };
    }
    return { ok: false, status: 401, error: "Invalid code" };
  }

  clearPinFailures(input.clientKey);
  return { ok: true };
}

export function pinClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const ip = forwarded || realIp || "unknown";
  return ip.slice(0, 128);
}
