"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { updatePartnerProfileAction } from "@/app/actions/partner-actions";
import { PartnerCountryField } from "@/components/partners/PartnerCountryField";
import {
  PartnerCheckbox,
  PartnerFormMessage,
  PartnerInput,
  PartnerSelect,
  PartnerSubmitButton,
} from "@/components/partners/PartnerFormControls";
import {
  PARTNER_ACTIVITY_OPTIONS,
  PARTNER_CHANNEL_OPTIONS,
  PARTNER_TIMEZONES,
} from "@/lib/partner/partner-onboarding-content";

type PartnerSettingsFormProps = {
  fullName: string;
  timezone: string;
  countryCode: string;
  activities: string[];
  channels: string[];
};

export function PartnerSettingsForm({
  fullName,
  timezone,
  countryCode,
  activities,
  channels,
}: PartnerSettingsFormProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const timezones = PARTNER_TIMEZONES.includes(timezone as (typeof PARTNER_TIMEZONES)[number])
    ? [...PARTNER_TIMEZONES]
    : [timezone, ...PARTNER_TIMEZONES];

  return (
    <form
      className="space-y-8"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSaved(false);
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await updatePartnerProfileAction(formData);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setSaved(true);
          router.refresh();
        });
      }}
    >
      <PartnerInput
        label="Full name"
        name="fullName"
        required
        autoComplete="name"
        defaultValue={fullName}
        minLength={2}
      />
      <div className="grid gap-6 sm:grid-cols-2">
        <PartnerCountryField name="countryCode" required defaultValue={countryCode} />
        <PartnerSelect
          label="Timezone"
          name="timezone"
          required
          defaultValue={timezone}
          options={timezones.map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") }))}
        />
      </div>

      <fieldset className="space-y-4">
        <legend className="mb-3 font-sans text-sm font-medium text-black">How you plan to help</legend>
        {PARTNER_ACTIVITY_OPTIONS.map((option) => (
          <PartnerCheckbox
            key={option.value}
            name="activities"
            value={option.value}
            label={option.label}
            defaultChecked={activities.includes(option.value)}
          />
        ))}
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-3 font-sans text-sm font-medium text-black">Where you share</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {PARTNER_CHANNEL_OPTIONS.map((option) => (
            <PartnerCheckbox
              key={option.value}
              name="channels"
              value={option.value}
              label={option.label}
              defaultChecked={channels.includes(option.value)}
            />
          ))}
        </div>
      </fieldset>

      {error && <PartnerFormMessage type="error">{error}</PartnerFormMessage>}
      {saved && <PartnerFormMessage type="success">Your profile has been saved.</PartnerFormMessage>}
      <PartnerSubmitButton pending={isPending} pendingLabel="Saving…">
        Save Profile
      </PartnerSubmitButton>
    </form>
  );
}
