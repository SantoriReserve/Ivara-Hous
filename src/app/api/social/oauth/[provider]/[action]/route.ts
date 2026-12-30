import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin/admin-auth";
import { siteUrl } from "@/lib/social/config";
import { verifyOAuthState } from "@/lib/social/crypto";
import { socialLog } from "@/lib/social/log";
import { completeInstagramOAuth, completeTikTokOAuth, completeYouTubeOAuth, instagramAuthUrl, tiktokAuthUrl, youtubeAuthUrl } from "@/lib/social/oauth";

const PROVIDERS = ["instagram", "youtube", "tiktok"] as const;
type Provider = (typeof PROVIDERS)[number];

function isProvider(value: string): value is Provider {
  return PROVIDERS.includes(value as Provider);
}

function adminRedirect(query: string): NextResponse {
  return NextResponse.redirect(`${siteUrl()}/admin/social?${query}`);
}

export async function GET(request: Request, context: { params: Promise<{ provider: string; action: string }> }) {
  const { provider, action } = await context.params;
  if (!isProvider(provider) || (action !== "start" && action !== "callback")) {
    return NextResponse.json({ error: "Unknown provider." }, { status: 404 });
  }

  if (action === "start") {
    const session = await getAdminSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
      const url = provider === "instagram" ? instagramAuthUrl() : provider === "youtube" ? youtubeAuthUrl() : tiktokAuthUrl();
      return NextResponse.redirect(url);
    } catch (error) {
      socialLog("warn", "oauth-start-unavailable", { provider, message: error instanceof Error ? error.message : "config" });
      return adminRedirect(`error=config&provider=${provider}`);
    }
  }

  const current = new URL(request.url);
  if (current.searchParams.get("error")) return adminRedirect(`error=denied&provider=${provider}`);
  const state = verifyOAuthState(current.searchParams.get("state") ?? "");
  const code = current.searchParams.get("code");
  if (!state || state.provider !== provider || !code) return adminRedirect(`error=state&provider=${provider}`);

  try {
    const discovered =
      provider === "instagram"
        ? await completeInstagramOAuth(code)
        : provider === "youtube"
          ? await completeYouTubeOAuth(code)
          : await completeTikTokOAuth(code);
    return adminRedirect(`connected=${provider}&discovered=${discovered}`);
  } catch (error) {
    socialLog("error", "oauth-callback-failed", { provider, message: error instanceof Error ? error.message : "token" });
    return adminRedirect(`error=token&provider=${provider}`);
  }
}
