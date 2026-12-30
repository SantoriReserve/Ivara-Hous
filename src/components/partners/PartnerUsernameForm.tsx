"use client";

import { useEffect, useState, useTransition } from "react";
import { setUsernameAction } from "@/app/actions/partner-actions";
import {
  PartnerCheckbox,
  PartnerFormMessage,
  PartnerInput,
  PartnerSubmitButton,
} from "@/components/partners/PartnerFormControls";
import { validateUsername } from "@/lib/partner/partner-username";

type PartnerUsernameFormProps = {
  username: string | null;
  showPublicName: boolean;
};

export function PartnerUsernameForm({ username, showPublicName }: PartnerUsernameFormProps) {
  const [value, setValue] = useState(username ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);
  const local = value.trim() ? validateUsername(value) : null;

  return (
    <form
      method="post"
      data-hydrated={hydrated ? "true" : "false"}
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setMessage(null);
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await setUsernameAction(formData);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setMessage("Username saved. Older published usernames still point to you and cannot be reused.");
        });
      }}
    >
      <PartnerInput
        label="Username"
        name="username"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        maxLength={24}
        required
        hint="3–24 letters, numbers, and single hyphens. Compared without case."
      />
      <p className="font-sans text-xs text-gray-mid" role="status">
        {!local && "Choose a public handle. Your partner ID and referral code stay the same."}
        {local && !local.ok && local.error}
        {local?.ok && local.username === username && "This is your current username."}
        {local?.ok && local.username !== username && `@${local.username} looks available. We'll confirm when you save.`}
      </p>
      <PartnerCheckbox
        name="showPublicName"
        defaultChecked={showPublicName}
        label="Show my username on invitation pages. Your email and legal name stay private."
      />
      <p className="font-sans text-xs leading-relaxed text-gray-mid">
        You can change this username later. The previous one is retired immediately, still routes to
        you, and cannot be claimed by anyone else. Sponsorship, commissions, and purchase history
        do not move.
      </p>
      {error && <PartnerFormMessage type="error">{error}</PartnerFormMessage>}
      {message && <PartnerFormMessage type="success">{message}</PartnerFormMessage>}
      <PartnerSubmitButton pending={isPending}>Save Username</PartnerSubmitButton>
    </form>
  );
}
