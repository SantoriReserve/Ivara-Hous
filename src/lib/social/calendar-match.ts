import type { CalendarCandidate, CalendarMatch, PostDraft } from "@/lib/social/types";

export function canonicalPostUrl(input: string): string | null {
  try {
    const url = new URL(input.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
    if (host === "instagram.com") {
      const parts = url.pathname.split("/").filter(Boolean);
      if ((parts[0] === "reel" || parts[0] === "p" || parts[0] === "tv") && parts[1]) {
        return `instagram.com/${parts[0]}/${parts[1]}`;
      }
    }
    if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
      const shorts = url.pathname.match(/\/shorts\/([^/]+)/);
      const id = shorts?.[1] || (host === "youtu.be" ? url.pathname.split("/").filter(Boolean)[0] : url.searchParams.get("v"));
      if (id) return `youtube.com/watch?v=${id}`;
    }
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
      const match = url.pathname.match(/\/video\/(\d+)/);
      if (match) return `tiktok.com/video/${match[1]}`;
    }
    return `${host}${url.pathname.replace(/\/$/, "")}`;
  } catch {
    return null;
  }
}

function urlsInText(text: string): string[] {
  return text.match(/https?:\/\/[^\s)]+/g) ?? [];
}

function hasToken(text: string, id: string): boolean {
  if (id.length < 5) return false;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_-])${escaped}(?=$|[^A-Za-z0-9_-])`).test(text);
}

function exactHit(candidate: CalendarCandidate, post: PostDraft): boolean {
  const haystack = `${candidate.title}\n${candidate.notes}`;
  if (hasToken(haystack, post.postId)) return true;
  const postUrl = post.permalink ? canonicalPostUrl(post.permalink) : null;
  if (!postUrl) return false;
  return urlsInText(haystack).some((url) => canonicalPostUrl(url) === postUrl);
}

function brandCompatible(candidate: CalendarCandidate, brand: string): "match" | "empty" | "conflict" {
  if (!candidate.project) return "empty";
  return candidate.project === brand ? "match" : "conflict";
}

function platformCompatible(candidate: CalendarCandidate, platform: string): boolean {
  if (candidate.platforms.length === 0) return true;
  const want = platform.toLowerCase();
  return candidate.platforms.some((item) => item.toLowerCase() === want);
}

/**
 * Exact post IDs and canonical URLs can link a post.
 * A same-day brand and platform coincidence is recorded for review and is not linked.
 */
export function matchCalendarEntry(input: {
  brand: string;
  platform: string;
  post: PostDraft;
  publishedDay: string;
  candidates: CalendarCandidate[];
}): CalendarMatch {
  const exact = input.candidates.filter((candidate) => exactHit(candidate, input.post));
  const usable = exact.filter((candidate) => {
    const brand = brandCompatible(candidate, input.brand);
    return brand !== "conflict" && platformCompatible(candidate, input.platform);
  });
  if (usable.length === 1) {
    return {
      status: "linked",
      pageId: usable[0].pageId,
      reason: "Matched an exact post ID or canonical URL on one calendar entry.",
    };
  }
  if (exact.length > 1 || usable.length > 1) {
    return {
      status: "review",
      candidateIds: (usable.length > 0 ? usable : exact).map((candidate) => candidate.pageId),
      reason: "More than one calendar entry contains this post identifier.",
    };
  }
  if (exact.length === 1 && usable.length === 0) {
    return {
      status: "review",
      candidateIds: [exact[0].pageId],
      reason: "An identifier matched a calendar entry whose project or platform conflicts.",
    };
  }

  const sameDay = input.candidates.filter((candidate) => {
    return (
      candidate.date?.slice(0, 10) === input.publishedDay &&
      brandCompatible(candidate, input.brand) === "match" &&
      platformCompatible(candidate, input.platform) &&
      candidate.platforms.length > 0
    );
  });
  if (sameDay.length === 1) {
    return {
      status: "review",
      candidateIds: [sameDay[0].pageId],
      reason: "One calendar entry shares the brand, platform, and day, without a verified post identifier.",
    };
  }
  if (sameDay.length > 1) {
    return {
      status: "review",
      candidateIds: sameDay.map((candidate) => candidate.pageId),
      reason: "Several calendar entries share the brand, platform, and day.",
    };
  }
  return {
    status: "unmatched",
    reason: "No calendar entry contained this post identifier or a single same-day candidate.",
  };
}
