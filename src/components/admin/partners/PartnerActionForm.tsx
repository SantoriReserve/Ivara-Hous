"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { PartnerAdminActionResult } from "@/app/actions/partner-admin-actions";
import { buttonClass } from "@/components/admin/partners/partner-admin-ui";

type PartnerActionFormProps = {
  action: (formData: FormData) => Promise<PartnerAdminActionResult>;
  submitLabel: string;
  /** Hidden inputs (ids etc.) included with every submit. */
  fields?: Record<string, string>;
  children?: React.ReactNode;
  variant?: keyof typeof buttonClass;
  /** Browser confirm() text shown before submitting. */
  confirmMessage?: string;
  resetOnSuccess?: boolean;
  className?: string;
};

/**
 * Thin client wrapper around a Server Action: shows pending/error/success state inline and
 * refreshes the server-rendered page afterwards. Authorization always happens in the action.
 */
export function PartnerActionForm({
  action,
  submitLabel,
  fields,
  children,
  variant = "primary",
  confirmMessage,
  resetOnSuccess = false,
  className = "flex flex-wrap items-center gap-2",
}: PartnerActionFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [result, setResult] = useState<PartnerAdminActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmMessage && !window.confirm(confirmMessage)) return;

    const formData = new FormData(event.currentTarget);
    setResult(null);
    startTransition(async () => {
      try {
        const next = await action(formData);
        setResult(next);
        if (next.ok) {
          if (resetOnSuccess) formRef.current?.reset();
          router.refresh();
        }
      } catch {
        setResult({ ok: false, error: "Request failed. Please try again." });
      }
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-1.5">
      <div className={className}>
        {Object.entries(fields ?? {}).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {children}
        <button type="submit" disabled={isPending} className={buttonClass[variant]}>
          {isPending ? "Working…" : submitLabel}
        </button>
      </div>
      {result ? (
        <div role="status" className="font-sans text-[11px] leading-snug">
          {result.ok ? (
            <>
              <p className="text-emerald-700">{result.message}</p>
              {result.detail ? (
                <p className="mt-1 select-all break-all border border-black/15 bg-black/[0.03] px-2 py-1 font-mono text-xs text-black">
                  {result.detail}
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-red-700">{result.error}</p>
          )}
        </div>
      ) : null}
    </form>
  );
}
