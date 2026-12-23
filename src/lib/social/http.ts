import { sanitizeErrorMessage } from "@/lib/social/log";

export class SocialHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | null;

  constructor(message: string, status: number, retryAfterMs: number | null = null) {
    super(message);
    this.name = "SocialHttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of ["access_token", "client_secret", "fb_exchange_token", "refresh_token", "code"]) {
      if (parsed.searchParams.has(key)) parsed.searchParams.set(key, "[redacted]");
    }
    return parsed.toString();
  } catch {
    return "[invalid-url]";
  }
}

export type SocialResponse = { status: number; json: unknown; headers?: Headers };

export type SocialRequest = (input: {
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}) => Promise<SocialResponse>;

export function retryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options?: {
    attempts?: number;
    sleep?: (ms: number) => Promise<void>;
    retryOn?: (error: unknown) => boolean;
  }
): Promise<T> {
  const attempts = options?.attempts ?? 3;
  const sleep = options?.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const retryOn =
    options?.retryOn ??
    ((error) => error instanceof SocialHttpError && retryableStatus(error.status));
  let last: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (attempt === attempts || !retryOn(error)) throw error;
      const retryAfter =
        error instanceof SocialHttpError && error.retryAfterMs != null
          ? Math.min(error.retryAfterMs, 10_000)
          : 0;
      if (error instanceof SocialHttpError && error.retryAfterMs != null && error.retryAfterMs > 10_000) {
        throw error;
      }
      await sleep(retryAfter || 250 * 2 ** (attempt - 1));
    }
  }
  throw last;
}

const nextAllowed = new Map<string, number>();

async function pace(host: string, minIntervalMs: number): Promise<void> {
  const now = Date.now();
  const allowed = nextAllowed.get(host) ?? 0;
  const delay = Math.max(0, allowed - now);
  nextAllowed.set(host, Math.max(allowed, now) + minIntervalMs);
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
}

function retryAfterMs(headers: Headers): number | null {
  const raw = headers.get("retry-after");
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(raw);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - Date.now());
}

export function createSocialRequest(minIntervalMs = 200): SocialRequest {
  return async function request(input) {
    const host = new URL(input.url).host;
    return withRetry(async () => {
      await pace(host, minIntervalMs);
      const response = await fetch(input.url, {
        method: input.method ?? "GET",
        headers: input.headers,
        body: input.body,
      });
      const text = await response.text();
      let json: unknown = null;
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          json = { raw: text.slice(0, 300) };
        }
      }
      if (!response.ok) {
        throw new SocialHttpError(
          `${response.status} ${redactUrl(input.url)} ${sanitizeErrorMessage(new Error(text.slice(0, 300)))}`,
          response.status,
          retryAfterMs(response.headers)
        );
      }
      return { status: response.status, json, headers: response.headers };
    });
  };
}

export function assertOk(response: SocialResponse, context: string): unknown {
  if (response.status >= 400) {
    const message =
      typeof response.json === "object" && response.json && "error" in response.json
        ? JSON.stringify((response.json as { error: unknown }).error).slice(0, 300)
        : `HTTP ${response.status}`;
    throw new SocialHttpError(`${context}: ${sanitizeErrorMessage(new Error(message))}`, response.status);
  }
  return response.json;
}

export function graphErrorMessage(json: unknown): string | null {
  if (!json || typeof json !== "object" || !("error" in json)) return null;
  const error = (json as { error?: { message?: string; code?: number } }).error;
  if (!error) return null;
  const message = error.message ? sanitizeErrorMessage(new Error(error.message)) : "Request failed";
  return error.code ? `${message} (${error.code})` : message;
}
