"use client";

import { useEffect, useId, useRef, useState } from "react";

type PartnerCopyLinkProps = {
  label: string;
  url: string;
};

/** Read-only URL with an accessible copy button. Falls back to selecting the text. */
export function PartnerCopyLink({ label, url }: PartnerCopyLinkProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      inputRef.current?.select();
      setStatus("failed");
    }
  }

  return (
    <div>
      <label htmlFor={inputId} className="sr-only">
        {label} link
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id={inputId}
          ref={inputRef}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className="luxury-input h-[48px] min-w-0 flex-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        />
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={`Copy ${label} link`}
          className="border border-black bg-black px-6 py-3 font-sans text-xs uppercase tracking-nav text-white transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          {status === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-2 min-h-[1rem] font-sans text-xs text-gray-mid" role="status">
        {status === "copied" && "Link copied to clipboard."}
        {status === "failed" && "Copy isn't available here. The link is selected so you can copy it manually."}
      </p>
    </div>
  );
}
