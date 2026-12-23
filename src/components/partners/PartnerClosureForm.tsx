"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestAccountClosureAction } from "@/app/actions/partner-actions";
import { PartnerFormMessage } from "@/components/partners/PartnerFormControls";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";
import Link from "next/link";

export function PartnerClosureForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      className="mt-5"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSuccess(false);
        startTransition(async () => {
          const result = await requestAccountClosureAction();
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setSuccess(true);
          router.refresh();
        });
      }}
    >
      <button
        type="submit"
        disabled={isPending}
        className="border border-black px-4 py-2 font-sans text-xs uppercase tracking-nav text-black disabled:opacity-50"
      >
        {isPending ? "Sending request…" : "Request account closure"}
      </button>
      <p className="mt-3 font-sans text-xs leading-relaxed text-gray-mid">
        Closure is reviewed by Ivara Hous. It does not delete recorded commissions. You can also
        open a{" "}
        <Link href={ROUTES.partnersSupport} className={PARTNER_LINK_CLASS}>
          support request
        </Link>
        .
      </p>
      {error ? <PartnerFormMessage type="error">{error}</PartnerFormMessage> : null}
      {success ? (
        <PartnerFormMessage type="success">
          Closure request sent. Ivara Hous will review it. Recorded commissions stay on file.
        </PartnerFormMessage>
      ) : null}
    </form>
  );
}
