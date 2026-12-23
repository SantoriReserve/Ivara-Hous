"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { partnerSignInAction } from "@/app/actions/partner-actions";
import {
  PartnerFormMessage,
  PartnerInput,
  PartnerSubmitButton,
} from "@/components/partners/PartnerFormControls";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";

export function PartnerLoginForm({ next }: { next?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formData = new FormData(event.currentTarget);
    if (next) formData.set("next", next);

    startTransition(async () => {
      // On success the action redirects; it only returns when sign-in failed.
      const result = await partnerSignInAction(formData);
      if (result && !result.ok) setError(result.error);
    });
  }

  return (
    <form
      method="post"
      action="/api/forms/native-post"
      data-hydrated={hydrated ? "true" : "false"}
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      <input type="hidden" name="returnTo" value={ROUTES.partnersLogin} />
      <PartnerInput
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        spellCheck={false}
      />
      <PartnerInput
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        minLength={8}
      />
      <div className="-mt-2 flex justify-end">
        <Link href={ROUTES.loginForgotPassword} className={`font-sans text-xs ${PARTNER_LINK_CLASS}`}>
          Forgot password?
        </Link>
      </div>

      {error && <PartnerFormMessage type="error">{error}</PartnerFormMessage>}

      <PartnerSubmitButton pending={isPending} pendingLabel="Signing in…" className="w-full">
        Sign In
      </PartnerSubmitButton>
    </form>
  );
}
