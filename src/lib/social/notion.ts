import { NOTION_DATA_SOURCES, NOTION_VERSION, requireEnv } from "@/lib/social/config";
import { SocialHttpError } from "@/lib/social/http";
import type {
  CalendarCandidate,
  ExistingAccount,
  ExistingBundle,
  ExistingPost,
  ExistingSnapshot,
  NotionWrite,
  SocialBrand,
  SocialPlatform,
} from "@/lib/social/types";

type NotionPage = {
  id: string;
  properties?: Record<string, unknown>;
};

const CALENDAR_ID = NOTION_DATA_SOURCES.calendar;

function notionHeaders(): HeadersInit {
  return {
    Authorization: `Bearer ${requireEnv("NOTION_API_KEY")}`,
    "Notion-Version": NOTION_VERSION,
    "Content-Type": "application/json",
  };
}

async function notion(path: string, init?: { method?: string; body?: unknown }): Promise<unknown> {
  const response = await fetch(`https://api.notion.com/v1${path}`, {
    method: init?.method ?? "GET",
    headers: notionHeaders(),
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const message = typeof json?.message === "string" ? json.message : `Notion HTTP ${response.status}`;
    throw new SocialHttpError(message.slice(0, 400), response.status);
  }
  return json;
}

function plainText(property: unknown): string {
  const record = property as { rich_text?: { plain_text?: string }[]; title?: { plain_text?: string }[] } | undefined;
  const parts = record?.rich_text ?? record?.title ?? [];
  return parts.map((part) => part.plain_text ?? "").join("");
}

function selectName(property: unknown): string | null {
  const name = (property as { select?: { name?: string } | null } | undefined)?.select?.name;
  return name ?? null;
}

function statusName(property: unknown): string | null {
  const name = (property as { status?: { name?: string } | null } | undefined)?.status?.name;
  return name ?? null;
}

function multiNames(property: unknown): string[] {
  const values = (property as { multi_select?: { name?: string }[] } | undefined)?.multi_select ?? [];
  return values.map((value) => value.name ?? "").filter(Boolean);
}

function dateStart(property: unknown): string | null {
  return (property as { date?: { start?: string } | null } | undefined)?.date?.start ?? null;
}

function relationIds(property: unknown): string[] {
  const values = (property as { relation?: { id?: string }[] } | undefined)?.relation ?? [];
  return values.map((value) => value.id ?? "").filter(Boolean);
}

async function queryAll(dataSourceId: string, filter: unknown): Promise<NotionPage[]> {
  const pages: NotionPage[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const body: Record<string, unknown> = { page_size: 100 };
    if (filter) body.filter = filter;
    if (cursor) body.start_cursor = cursor;
    const json = (await notion(`/data_sources/${dataSourceId}/query`, { method: "POST", body })) as {
      results?: NotionPage[];
      has_more?: boolean;
      next_cursor?: string | null;
    };
    pages.push(...(json.results ?? []));
    if (!json.has_more || !json.next_cursor) break;
    cursor = json.next_cursor;
  }
  return pages;
}

export function parseCalendarPage(page: NotionPage): CalendarCandidate {
  const properties = page.properties ?? {};
  const date = dateStart(properties.Date);
  return {
    pageId: page.id,
    title: plainText(properties.Activity),
    project: selectName(properties.Project),
    platforms: multiNames(properties.Platform),
    date: date ? date.slice(0, 10) : null,
    notes: plainText(properties.Notes),
    status: statusName(properties.Status),
  };
}

export async function loadCalendarCandidates(): Promise<CalendarCandidate[]> {
  const pages = await queryAll(CALENDAR_ID, undefined);
  return pages.map(parseCalendarPage);
}

export async function loadExistingBundle(input: {
  brand: SocialBrand;
  platform: SocialPlatform;
  externalAccountId: string | null;
}): Promise<ExistingBundle> {
  const accounts = await queryAll(NOTION_DATA_SOURCES.accounts, {
    and: [
      { property: "Brand", select: { equals: input.brand } },
      { property: "Platform", select: { equals: input.platform } },
    ],
  });
  const accountPages = accounts.map((page) => ({
    pageId: page.id,
    connectionStatus: selectName(page.properties?.["Connection Status"]),
  }));
  let posts: ExistingPost[] = [];
  let snapshots: ExistingSnapshot[] = [];
  if (input.externalAccountId) {
    try {
      const postPages = await queryAll(NOTION_DATA_SOURCES.posts, {
        and: [
          { property: "Platform", select: { equals: input.platform } },
          { property: "External Account ID", rich_text: { equals: input.externalAccountId } },
        ],
      });
      posts = postPages.map((page) => ({
        pageId: page.id,
        postId: plainText(page.properties?.["Post ID"]),
        externalAccountId: plainText(page.properties?.["External Account ID"]),
        source: selectName(page.properties?.Source),
        format: selectName(page.properties?.Format),
        calendarEntryIds: relationIds(page.properties?.["Calendar Entry"]),
      }));
      const snapshotPages = await queryAll(NOTION_DATA_SOURCES.snapshots, {
        and: [
          { property: "Platform", select: { equals: input.platform } },
          { property: "External Account ID", rich_text: { equals: input.externalAccountId } },
        ],
      });
      snapshots = snapshotPages.flatMap((page) => {
        const date = dateStart(page.properties?.Date);
        if (!date) return [];
        return [{ pageId: page.id, date: date.slice(0, 10), source: selectName(page.properties?.Source) }];
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!/External Account ID|Could not find property/i.test(message)) throw error;
    }
  }
  return {
    account: accountPages[0] ?? null,
    duplicateAccounts: Math.max(0, accountPages.length - 1),
    posts,
    snapshots,
  };
}

const SYNC_STATUS = {
  select: {
    options: [
      { name: "Synced", color: "green" },
      { name: "Error", color: "red" },
      { name: "Skipped", color: "gray" },
      { name: "Pending", color: "yellow" },
    ],
  },
};

const CALENDAR_MATCH = {
  select: {
    options: [
      { name: "Linked", color: "green" },
      { name: "Needs Review", color: "orange" },
      { name: "Unmatched", color: "gray" },
    ],
  },
};

/**
 * Adds missing sync properties. Existing properties, options, and rows are left in place.
 * The editorial calendar data source is never patched.
 */
export async function ensureAnalyticsSchema(): Promise<void> {
  await ensureProperties(NOTION_DATA_SOURCES.accounts, {
    "External Account ID": { rich_text: {} },
    "Sync Status": SYNC_STATUS,
    "Unavailable Metrics": { rich_text: {} },
    "Sync Notes": { rich_text: {} },
  });
  await ensureProperties(NOTION_DATA_SOURCES.posts, {
    "External Account ID": { rich_text: {} },
    "Sync Status": SYNC_STATUS,
    "Unavailable Metrics": { rich_text: {} },
    "Sync Notes": { rich_text: {} },
    "Calendar Match": CALENDAR_MATCH,
  });
  await ensureProperties(NOTION_DATA_SOURCES.snapshots, {
    "External Account ID": { rich_text: {} },
    "Sync Status": SYNC_STATUS,
    "Unavailable Metrics": { rich_text: {} },
    "Sync Notes": { rich_text: {} },
  });
}

async function ensureProperties(dataSourceId: string, additions: Record<string, unknown>): Promise<void> {
  if (dataSourceId === CALENDAR_ID) {
    throw new Error("Refusing to modify the editorial calendar.");
  }
  const current = (await notion(`/data_sources/${dataSourceId}`)) as { properties?: Record<string, unknown> };
  const missing: Record<string, unknown> = {};
  for (const [name, definition] of Object.entries(additions)) {
    if (!current.properties?.[name]) missing[name] = definition;
  }
  if (Object.keys(missing).length === 0) return;
  await notion(`/data_sources/${dataSourceId}`, { method: "PATCH", body: { properties: missing } });
}

export async function applyNotionWrites(writes: NotionWrite[]): Promise<void> {
  for (const write of writes) {
    if ("Notes" in write.properties || "Content Pillar" in write.properties) {
      throw new Error("Refusing to write editorial fields.");
    }
    const dataSourceId =
      write.kind === "account"
        ? NOTION_DATA_SOURCES.accounts
        : write.kind === "post"
          ? NOTION_DATA_SOURCES.posts
          : NOTION_DATA_SOURCES.snapshots;
    const allowed = new Set<string>([
      NOTION_DATA_SOURCES.accounts,
      NOTION_DATA_SOURCES.posts,
      NOTION_DATA_SOURCES.snapshots,
    ]);
    if (!allowed.has(dataSourceId)) {
      throw new Error("Refusing to write outside the analytics databases.");
    }
    if (write.action === "create") {
      await notion("/pages", {
        method: "POST",
        body: { parent: { type: "data_source_id", data_source_id: dataSourceId }, properties: write.properties },
      });
    } else if (write.pageId) {
      await notion(`/pages/${write.pageId}`, { method: "PATCH", body: { properties: write.properties } });
    }
  }
}

export type { ExistingAccount, ExistingPost, ExistingSnapshot };
