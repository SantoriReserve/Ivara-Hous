const SECRET_KEY = /token|secret|password|authorization|ciphertext/i;

export function sanitizeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unknown error";
  return message
    .replace(/act\.[A-Za-z0-9._\-+/=]+/g, "[redacted]")
    .replace(/rft\.[A-Za-z0-9._\-+/=]+/g, "[redacted]")
    .replace(/ya29\.[A-Za-z0-9._\-+/=]+/g, "[redacted]")
    .replace(/EAA[A-Za-z0-9]+/g, "[redacted]")
    .replace(/(access_token|client_secret|refresh_token|fb_exchange_token|code)=([^&\s]+)/gi, "$1=[redacted]")
    .slice(0, 500);
}

export function socialLog(
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, unknown> = {}
): void {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (SECRET_KEY.test(key)) continue;
    safe[key] = typeof value === "string" ? sanitizeErrorMessage(new Error(value)) : value;
  }
  const line = JSON.stringify({ scope: "social", level, event, ...safe });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}
