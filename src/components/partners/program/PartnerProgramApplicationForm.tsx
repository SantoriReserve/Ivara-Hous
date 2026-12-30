"use client";

import { useState } from "react";
import { PartnerCountryField } from "@/components/partners/PartnerCountryField";
import { Button } from "@/components/ui/Button";
import {
  PARTNER_APPLICATION_ACTIVITIES,
  PARTNER_APPLICATION_CHANNELS,
} from "@/lib/partner/partner-program-application-options";

const EARNING_NOTICE =
  "Submitting an application does not activate commission earning. Participation and payout eligibility must be confirmed before earning activities begin.";

export function PartnerProgramApplicationForm({ sponsorReference = "" }: { sponsorReference?: string }) {
  const [startedAt] = useState(() => Date.now());
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ status: "received" | "duplicate"; reference: string } | null>(null);

  if (result) {
    return (
      <div className="border border-black/10 bg-white p-8 sm:p-10" role="status">
        <p className="luxury-label">Application</p>
        <h2 className="mt-4 font-serif text-3xl font-normal tracking-tight text-black">
          Your application has been received.
        </h2>
        <p className="luxury-body mt-5">Application reference: {result.reference}</p>
        <p className="luxury-body mt-4">
          {result.status === "duplicate"
            ? "This reference was already on file. A second application was not created."
            : "Ivara Hous has your application and will review it. This confirmation does not create a partner account."}
        </p>
        <p className="mt-5 font-sans text-sm leading-relaxed text-black">{EARNING_NOTICE}</p>
      </div>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    setPending(true);
    try {
      const response = await fetch("/api/partners/program-application", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: form.get("fullName"),
          email: form.get("email"),
          countryCode: form.get("countryCode"),
          channels: form.getAll("channels"),
          activities: form.getAll("activities"),
          privacyConsent: form.get("privacyConsent") === "on",
          marketingOptIn: form.get("marketingOptIn") === "on",
          companyWebsite: form.get("companyWebsite"),
          startedAt,
          idempotencyKey,
          sponsorReference,
        }),
      });
      const json = (await response.json()) as { success?: boolean; error?: string; status?: string; reference?: string };
      if (!response.ok || !json.success || !json.reference) {
        setError(json.error ?? "We could not store your application. Please try again shortly.");
        return;
      }
      setResult({ status: json.status === "duplicate" ? "duplicate" : "received", reference: json.reference });
    } catch {
      setError("We could not store your application. Please try again shortly.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-8" onSubmit={onSubmit}>
      <p className="border border-black/15 bg-white p-5 font-sans text-sm leading-relaxed text-black">
        {EARNING_NOTICE}
      </p>

      <div className="grid gap-6 sm:grid-cols-2">
        <label className="block space-y-2 font-sans text-sm">
          <span className="font-medium text-black">Name</span>
          <input name="fullName" required autoComplete="name" minLength={2} maxLength={120} className="luxury-input" />
        </label>
        <label className="block space-y-2 font-sans text-sm">
          <span className="font-medium text-black">Email</span>
          <input name="email" type="email" required autoComplete="email" maxLength={200} className="luxury-input" />
        </label>
      </div>

      <PartnerCountryField
        hint="We welcome partners across locations. Participation is subject to eligibility and payout availability in your country, confirmed before earning activities are activated."
      />

      <fieldset className="space-y-3">
        <legend className="font-sans text-sm font-medium text-black">How you would participate</legend>
        {PARTNER_APPLICATION_ACTIVITIES.map((option) => (
          <label key={option.value} className="flex items-start gap-3 font-sans text-sm leading-relaxed text-black">
            <input type="checkbox" name="activities" value={option.value} className="mt-1" />
            {option.label}
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-sans text-sm font-medium text-black">Relevant channels</legend>
        {PARTNER_APPLICATION_CHANNELS.map((option) => (
          <label key={option.value} className="flex items-start gap-3 font-sans text-sm leading-relaxed text-black">
            <input type="checkbox" name="channels" value={option.value} className="mt-1" />
            {option.label}
          </label>
        ))}
      </fieldset>

      <div className="space-y-4 border border-black/10 bg-[#fafafa] p-5">
        <p className="font-sans text-sm leading-relaxed text-gray-mid">
          Ivara Hous stores your name, email, country, selected channels, and selected activities so the
          team can review this application and contact you about it. The time of submission and a hashed
          network identifier are stored to limit spam. You are not added to a marketing list unless you
          choose that separately below.
        </p>
        <label className="flex items-start gap-3 font-sans text-sm leading-relaxed text-black">
          <input type="checkbox" name="privacyConsent" required className="mt-1" />
          I agree to Ivara Hous storing this application and contacting me about it.
        </label>
        <label className="flex items-start gap-3 font-sans text-sm leading-relaxed text-black">
          <input type="checkbox" name="marketingOptIn" className="mt-1" />
          Send me occasional updates about Ivara Hous. This is optional and is not required to apply.
        </label>
      </div>

      <div className="absolute left-[-9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
        <label>
          Company website
          <input name="companyWebsite" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {error ? (
        <p className="font-sans text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      <Button type="submit" variant="primary" size="md" disabled={pending}>
        {pending ? "Sending…" : "Apply to Become a Partner"}
      </Button>
    </form>
  );
}
