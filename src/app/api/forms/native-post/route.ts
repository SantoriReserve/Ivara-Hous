import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function sameOriginPath(request: Request, value: FormDataEntryValue | null): string {
  const requested = typeof value === "string" ? value : "";
  if (requested.startsWith("/") && !requested.startsWith("//") && !requested.includes("\\")) {
    return requested.split("?")[0] || "/";
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const url = new URL(referer);
      if (url.origin === new URL(request.url).origin) return url.pathname || "/";
    } catch {
      return "/";
    }
  }
  return "/";
}

/**
 * Accepts a password form submitted before JavaScript loads.
 * The body is discarded and never logged. The browser is sent back to the form.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const path = sameOriginPath(request, form?.get("returnTo") ?? null);
  const response = NextResponse.redirect(new URL(path, request.url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
