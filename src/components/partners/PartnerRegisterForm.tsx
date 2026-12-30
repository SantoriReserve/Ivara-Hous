"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { registerPartnerAction } from "@/app/actions/partner-actions";
import { PartnerCountryField } from "@/components/partners/PartnerCountryField";
import {
  PartnerFormMessage,
  PartnerInput,
  PartnerSubmitButton,
} from "@/components/partners/PartnerFormControls";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";
import {
  PARTNER_APPLICATION_ACTIVITIES,
  PARTNER_APPLICATION_CHANNELS,
} from "@/lib/partner/partner-program-application-options";

type PartnerRegisterFormProps = {
  invitationRequired: boolean;
  defaultInvitationCode?: string;
  defaultSponsorReference?: string;
  /** When signed in, the account already exists and only the partner profile is needed. */
  signedInEmail?: string;
};

export function PartnerRegisterForm({
  invitationRequired,
  defaultInvitationCode = "",
  defaultSponsorReference = "",
  signedInEmail,
}: PartnerRegisterFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      const result = await registerPartnerAction(formData);
      if (!result) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.verificationRequired) {
        setVerificationEmail(result.email);
      }
    });
  }

  if (verificationEmail) {
    return (
      <div className="space-y-4" role="status">
        <h2 className="font-serif text-2xl font-normal tracking-tight text-black">
          Verify your email
        </h2>
        <p className="font-sans text-sm leading-relaxed text-gray-mid">
          We sent a verification link to <strong className="font-medium text-black">{verificationEmail}</strong>.
          Open it to confirm your address and continue into guided onboarding. Your account is not
          ready until that link is confirmed.
        </p>
        <p className="font-sans text-sm text-gray-mid">
          Already verified?{" "}
          <Link href={ROUTES.partnersLogin} className={PARTNER_LINK_CLASS}>
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form
      method="post"
      action="/api/forms/native-post"
      data-hydrated={hydrated ? "true" : "false"}
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      <input type="hidden" name="returnTo" value={ROUTES.partnersRegister} />
      <input type="hidden" name="sponsorReference" value={defaultSponsorReference} />

      {!invitationRequired ? null : (
        <PartnerInput
          label="Invitation code"
          name="invitationCode"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
          defaultValue={defaultInvitationCode}
          hint="Partner access is by invitation during private testing."
        />
      )}
      {!invitationRequired && defaultInvitationCode ? (
        <input type="hidden" name="invitationCode" value={defaultInvitationCode} />
      ) : null}
      {!invitationRequired && !defaultInvitationCode ? (
        <PartnerInput
          label="Invitation code (optional)"
          name="invitationCode"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          defaultValue=""
          hint="Enter a code if you were invited. You can also join without one."
        />
      ) : null}

      <PartnerInput
        label="Full name"
        name="fullName"
        type="text"
        autoComplete="name"
        required
        minLength={2}
      />
      {signedInEmail ? (
        <PartnerInput
          label="Email"
          name="email"
          type="email"
          defaultValue={signedInEmail}
          readOnly
          hint="You're signed in. This partner profile will use your existing account."
        />
      ) : (
        <>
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
            autoComplete="new-password"
            required
            minLength={8}
            hint="At least 8 characters. Passwords are never emailed."
          />
          <PartnerInput
            label="Confirm password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
        </>
      )}

      <PartnerCountryField
        name="countryCode"
        label="Country or territory"
        hint="We welcome partners across locations. Participation is subject to eligibility and payout availability in your country, confirmed before earning activities are activated."
      />

      <fieldset className="space-y-3">
        <legend className="font-sans text-sm font-medium text-black">Intended partner activities</legend>
        {PARTNER_APPLICATION_ACTIVITIES.map((option) => (
          <label key={option.value} className="flex gap-3 font-sans text-sm text-gray-mid">
            <input type="checkbox" name="activities" value={option.value} className="mt-1" />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-sans text-sm font-medium text-black">Relevant channels</legend>
        {PARTNER_APPLICATION_CHANNELS.map((option) => (
          <label key={option.value} className="flex gap-3 font-sans text-sm text-gray-mid">
            <input type="checkbox" name="channels" value={option.value} className="mt-1" />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>

      <label className="flex gap-3 font-sans text-sm text-gray-mid">
        <input type="checkbox" name="privacyConsent" required className="mt-1" />
        <span>I agree to Ivara Hous storing this registration and contacting me about onboarding.</span>
      </label>
      <label className="flex gap-3 font-sans text-sm text-gray-mid">
        <input type="checkbox" name="marketingOptIn" className="mt-1" />
        <span>Send me occasional updates about Ivara Hous. Optional and not required to join.</span>
      </label>

      <div className="absolute -left-[9999px]" aria-hidden="true">
        <label>
          Company website
          <input name="companyWebsite" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {error && (
        <div className="space-y-2">
          <PartnerFormMessage type="error">{error}</PartnerFormMessage>
          {/already exists/i.test(error) && (
            <p className="font-sans text-sm text-gray-mid">
              <Link href={ROUTES.partnersLogin} className={PARTNER_LINK_CLASS}>
                Sign in to your existing account
              </Link>
            </p>
          )}
        </div>
      )}

      <PartnerSubmitButton pending={isPending} pendingLabel="Creating account…" className="w-full">
        Join Ivara Partners
      </PartnerSubmitButton>
      <p className="font-sans text-xs leading-relaxed text-gray-mid">
        Creating an account does not activate commission earning or payouts. Your dashboard lists the
        remaining steps for verification, onboarding, earning eligibility, and payout setup.
      </p>
    </form>
  );
}
