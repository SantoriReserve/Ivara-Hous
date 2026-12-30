"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { runPartnerTestMoneyPreviewAction } from "@/app/actions/partner-actions";
import { PartnerFormMessage } from "@/components/partners/PartnerFormControls";

export function PartnerTestMoneyPreviewForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function run(phase: "fail" | "complete") {
    setError(null);
    setMessage(null);
    const formData = new FormData();
    formData.set("phase", phase);
    startTransition(async () => {
      const result = await runPartnerTestMoneyPreviewAction(formData);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setMessage(result.message);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <p className="font-sans text-sm leading-relaxed text-gray-mid">
        These buttons move labeled test money only. Run the failure first, then complete the
        recovered payout. No bank is contacted.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={isPending}
          onClick={() => run("fail")}
          className="border border-black px-4 py-2 font-sans text-xs uppercase tracking-nav text-black disabled:opacity-50"
        >
          Simulate failed test payout
        </button>
        <button
          type="button"
          disabled={isPending}
          onClick={() => run("complete")}
          className="border border-black bg-black px-4 py-2 font-sans text-xs uppercase tracking-nav text-white disabled:opacity-50"
        >
          Complete recovered test payout
        </button>
      </div>
      {error ? <PartnerFormMessage type="error">{error}</PartnerFormMessage> : null}
      {message ? <PartnerFormMessage type="success">{message}</PartnerFormMessage> : null}
    </div>
  );
}
