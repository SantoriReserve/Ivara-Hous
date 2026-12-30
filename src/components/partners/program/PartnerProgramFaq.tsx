"use client";

import { useId, useMemo, useState } from "react";
import type { PartnerProgramFaq } from "@/lib/partner/partner-program-content";

type PartnerProgramFaqProps = {
  items: PartnerProgramFaq[];
  categories: readonly string[];
};

export function PartnerProgramFaqList({ items, categories }: PartnerProgramFaqProps) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const normalized = query.trim().toLowerCase();

  const visible = useMemo(
    () =>
      items.filter((item) => {
        const categoryMatch = category === "All" || item.category === category;
        if (!categoryMatch) return false;
        if (!normalized) return true;
        return `${item.question} ${item.answer}`.toLowerCase().includes(normalized);
      }),
    [items, category, normalized]
  );

  return (
    <div>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl">
          <label htmlFor={searchId} className="luxury-label">
            Search questions
          </label>
          <input
            id={searchId}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="luxury-input mt-3"
            type="search"
            placeholder="Try commissions, travel, or username"
          />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Question categories">
          {["All", ...categories].map((item) => {
            const selected = item === category;
            return (
              <button
                key={item}
                type="button"
                aria-pressed={selected}
                onClick={() => setCategory(item)}
                className={`shrink-0 border px-3 py-2 font-sans text-[11px] uppercase tracking-nav ${
                  selected ? "border-black bg-black text-white" : "border-black/15 text-gray-mid hover:border-black hover:text-black"
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      <p className="mt-6 font-sans text-sm text-gray-mid" aria-live="polite">
        {visible.length} {visible.length === 1 ? "question" : "questions"}
        {normalized || category !== "All" ? " match this view. Clear the search to read every answer." : "."}
      </p>

      {visible.length === 0 ? (
        <p className="mt-8 font-sans text-sm text-black">No question matches that search.</p>
      ) : (
        <div className="mt-8 divide-y divide-black/10 border-y border-black/10">
          {visible.map((item) => (
            <details key={item.id} open className="group py-6">
              <summary className="cursor-pointer list-none font-serif text-2xl font-normal tracking-tight text-black [&::-webkit-details-marker]:hidden">
                <span className="luxury-label mb-3 block text-gray-muted">{item.category}</span>
                {item.question}
              </summary>
              <p className="luxury-body mt-4 max-w-3xl">{item.answer}</p>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
