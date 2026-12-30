"use client";

export function PrintDocumentButton() {
  return (
    <button
      type="button"
      className="no-print border border-black px-4 py-2 font-sans text-[11px] uppercase tracking-nav text-black"
      onClick={() => window.print()}
    >
      Print
    </button>
  );
}
