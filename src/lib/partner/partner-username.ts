export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
export const USERNAME_CHANGE_LIMIT = 5;
export const USERNAME_CHANGE_WINDOW_MS = 15 * 60 * 1000;

const USERNAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const RESERVED = new Set([
  "admin",
  "api",
  "auth",
  "about",
  "billing",
  "business",
  "claim",
  "contact",
  "content",
  "creator",
  "creators",
  "dashboard",
  "earnings",
  "favicon",
  "finance",
  "founder",
  "help",
  "home",
  "ivara",
  "ivarahous",
  "join",
  "links",
  "login",
  "mail",
  "network",
  "null",
  "official",
  "offers",
  "operations",
  "opportunities",
  "partners",
  "payouts",
  "resources",
  "root",
  "settings",
  "staff",
  "stripe",
  "support",
  "synthetic",
  "system",
  "test",
  "travel",
  "undefined",
  "webhook",
  "www",
]);

const BLOCKED_FRAGMENTS = ["ivara", "official", "staff", "admin", "fuck", "shit", "nazi", "slut"];

export type UsernameValidation =
  | { ok: true; username: string }
  | { ok: false; error: string };

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function validateUsername(value: string): UsernameValidation {
  const username = normalizeUsername(value);
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return { ok: false, error: `Use ${USERNAME_MIN}–${USERNAME_MAX} characters.` };
  }
  if (!USERNAME_PATTERN.test(username)) {
    return {
      ok: false,
      error: "Use letters, numbers, and single hyphens. Don’t start or end with a hyphen.",
    };
  }
  if (RESERVED.has(username) || BLOCKED_FRAGMENTS.some((fragment) => username.includes(fragment))) {
    return { ok: false, error: "That username is reserved." };
  }
  return { ok: true, username };
}

type AttemptBucket = { count: number; resetAt: number };
const attempts = new Map<string, AttemptBucket>();

export function resetUsernameRateLimiter(): void {
  attempts.clear();
}

export function assertUsernameChangeAllowed(partnerId: string, now = Date.now()): string | null {
  const bucket = attempts.get(partnerId);
  if (!bucket || now >= bucket.resetAt) return null;
  if (bucket.count >= USERNAME_CHANGE_LIMIT) {
    const minutes = Math.max(1, Math.ceil((bucket.resetAt - now) / 60000));
    return `Too many username attempts. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  }
  return null;
}

export function recordUsernameAttempt(partnerId: string, now = Date.now()): void {
  const bucket = attempts.get(partnerId);
  if (!bucket || now >= bucket.resetAt) {
    attempts.set(partnerId, { count: 1, resetAt: now + USERNAME_CHANGE_WINDOW_MS });
    return;
  }
  bucket.count += 1;
}
