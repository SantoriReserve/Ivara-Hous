"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ROUTES } from "@/lib/constants";

export default function PartnersError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[partners] Page error:", error);
  }, [error]);

  return (
    <section className="py-section sm:py-section-md">
      <div className="luxury-container">
        <div className="mx-auto max-w-xl" role="alert">
          <p className="luxury-label mb-4 !text-gray-mid">Partner Platform</p>
          <h1 className="font-serif text-3xl font-normal tracking-tight text-black">
            Something went wrong
          </h1>
          <p className="mt-4 font-sans text-sm leading-relaxed text-gray-mid">
            This page couldn&apos;t be loaded. Your information is safe. Try again, and if it
            continues, the Partner Platform tables may not be set up yet.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={reset}
              className="border border-black bg-black px-8 py-3.5 font-sans text-xs uppercase tracking-luxury text-white transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
            >
              Try Again
            </button>
            <Link
              href={ROUTES.partners}
              className="font-sans text-sm text-black underline underline-offset-4"
            >
              Back to Partner Platform
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
