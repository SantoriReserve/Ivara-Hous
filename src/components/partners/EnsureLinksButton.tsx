"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ensurePartnerLinksAction } from "@/app/actions/partner-actions";
import { PartnerFormMessage, PartnerSubmitButton } from "@/components/partners/PartnerFormControls";

export function EnsureLinksButton({ label = "Create My Links" }: { label?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await ensurePartnerLinksAction();
          if (!result.ok) {
            setError(result.error);
            return;
          }
          router.refresh();
        });
      }}
      className="space-y-4"
    >
      <PartnerSubmitButton pending={isPending} pendingLabel="Creating…">
        {label}
      </PartnerSubmitButton>
      {error && <PartnerFormMessage type="error">{error}</PartnerFormMessage>}
    </form>
  );
}
