"use client";

import { useEffect, useId, useRef, useState } from "react";
import { savePartnerGuideAction } from "@/app/actions/partner-actions";

type PartnerLinkToolsProps = {
  label: string;
  url: string;
  explanation: string;
  originLabel: string;
};

export function PartnerLinkTools({ label, url, explanation, originLabel }: PartnerLinkToolsProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"idle" | "copied" | "failed" | "shared">("idle");
  const [shareMessage, setShareMessage] = useState<string | null>(null);

  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
      void savePartnerGuideAction({ copiedFirstLink: true });
    } catch {
      inputRef.current?.select();
      setStatus("failed");
    }
  }

  async function handleShare() {
    setShareMessage(null);
    if (!navigator.share) {
      setShareMessage("This device doesn't offer a share sheet. Copy the link instead.");
      return;
    }
    try {
      await navigator.share({ title: label, text: explanation, url });
      setStatus("shared");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareMessage("Sharing didn't complete. Copy the link instead.");
    }
  }

  return (
    <div>
      <p className="font-sans text-xs uppercase tracking-nav text-gray-mid">{originLabel}</p>
      <label htmlFor={inputId} className="sr-only">
        {label} link
      </label>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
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
          className="border border-black bg-black px-6 py-3 font-sans text-xs uppercase tracking-nav text-white transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          {status === "copied" ? "Copied" : "Copy Link"}
        </button>
      </div>
      <p className="mt-2 min-h-[1rem] font-sans text-xs text-gray-mid" role="status">
        {status === "copied" && "Link copied."}
        {status === "failed" && "Copy isn't available here. The link is selected so you can copy it manually."}
        {status === "shared" && "Share sheet opened."}
      </p>
      <p className="mt-2 max-w-prose font-sans text-sm leading-relaxed text-gray-mid">{explanation}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center border border-black bg-white px-4 py-2 font-sans text-xs uppercase tracking-nav text-black hover:bg-black hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          Open Preview
        </a>
        <button
          type="button"
          onClick={() => void handleShare()}
          className="inline-flex items-center justify-center border border-black bg-white px-4 py-2 font-sans text-xs uppercase tracking-nav text-black hover:bg-black hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          Share
        </button>
        <a
          href={`/api/partners/qr?url=${encodeURIComponent(url)}`}
          download
          className="inline-flex items-center justify-center border border-black bg-white px-4 py-2 font-sans text-xs uppercase tracking-nav text-black hover:bg-black hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          Download QR
        </a>
      </div>
      {shareMessage && (
        <p className="mt-2 font-sans text-xs text-gray-mid" role="status">
          {shareMessage}
        </p>
      )}
    </div>
  );
}
