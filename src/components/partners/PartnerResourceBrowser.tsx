"use client";

import { useMemo, useState } from "react";
import { savePartnerGuideAction } from "@/app/actions/partner-actions";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";

export type ResourceCard = {
  id: string;
  title: string;
  category: string;
  summary: string;
  body: string;
  version: string;
  assetUrl: string | null;
  missingFile: boolean;
  documentPath: string | null;
  downloadPath: string | null;
};

function isHttps(url: string | null): url is string {
  if (!url) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function PartnerResourceBrowser({ resources }: { resources: ResourceCard[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [visited, setVisited] = useState(false);

  const categories = useMemo(
    () => ["all", ...Array.from(new Set(resources.map((resource) => resource.category)))],
    [resources]
  );

  const visible = resources.filter((resource) => {
    const haystack = `${resource.title} ${resource.summary} ${resource.body}`.toLowerCase();
    const matchesQuery = haystack.includes(query.trim().toLowerCase());
    const matchesCategory = category === "all" || resource.category === category;
    return matchesQuery && matchesCategory;
  });

  return (
    <div>
      <form
        className="mb-8 grid gap-4 sm:grid-cols-[1fr_12rem]"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="font-sans text-sm text-black">
          Search
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="luxury-input mt-2 h-[48px] w-full text-sm"
          />
        </label>
        <label className="font-sans text-sm text-black">
          Service
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="luxury-input mt-2 h-[48px] w-full text-sm"
          >
            {categories.map((item) => (
              <option key={item} value={item}>
                {item === "all" ? "All" : item}
              </option>
            ))}
          </select>
        </label>
      </form>

      {visible.length === 0 ? (
        <p className="font-sans text-sm text-gray-mid">No approved resources match that search.</p>
      ) : (
        <ul className="space-y-6">
          {visible.map((resource) => (
            <li key={resource.id} className="border border-black/10 bg-white p-6 sm:p-8">
              <p className="font-sans text-xs uppercase tracking-nav text-gray-mid">{resource.category}</p>
              <h2 className="mt-2 font-serif text-2xl font-normal text-black">{resource.title}</h2>
              {resource.summary && (
                <p className="mt-2 font-sans text-sm text-gray-mid">{resource.summary}</p>
              )}
              {resource.body && (
                <p className="mt-4 max-w-prose whitespace-pre-line font-sans text-sm leading-relaxed text-black">
                  {resource.body}
                </p>
              )}
              <p className="mt-4 font-sans text-xs text-gray-mid">Version {resource.version}</p>
              <div className="mt-4 flex flex-wrap gap-4 font-sans text-sm">
                {resource.documentPath ? (
                  <a href={resource.documentPath} className={PARTNER_LINK_CLASS}>
                    Open and print
                  </a>
                ) : null}
                {resource.downloadPath ? (
                  <a href={resource.downloadPath} className={PARTNER_LINK_CLASS}>
                    Download text
                  </a>
                ) : null}
                {isHttps(resource.assetUrl) ? (
                  <a href={resource.assetUrl} target="_blank" rel="noopener noreferrer" className={PARTNER_LINK_CLASS}>
                    Download uploaded file
                  </a>
                ) : null}
              </div>
              {resource.missingFile ? (
                <p className="mt-3 font-sans text-sm text-gray-mid">
                  No separate founder file is uploaded. The text above is the current wording and can be printed or downloaded.
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {!visited && (
        <button
          type="button"
          className="mt-8 font-sans text-xs uppercase tracking-nav text-black underline underline-offset-4"
          onClick={() => {
            setVisited(true);
            void savePartnerGuideAction({ visitedResources: true });
          }}
        >
          Mark resources reviewed
        </button>
      )}
    </div>
  );
}
