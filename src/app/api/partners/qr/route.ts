import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { getPartnerLinkOrigin } from "@/lib/partner/partner-public-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** SVG QR for a same-origin partner link. Refuses other hosts. */
export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("url") ?? "";
  const { origin } = getPartnerLinkOrigin();
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return NextResponse.json({ error: "Invalid link" }, { status: 400 });
  }
  if (parsed.origin !== origin) {
    return NextResponse.json({ error: "Invalid link" }, { status: 400 });
  }

  const svg = await QRCode.toString(parsed.toString(), { type: "svg", margin: 1, width: 256 });
  return new NextResponse(svg, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Content-Disposition": "attachment; filename=ivara-partner-link.svg",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
