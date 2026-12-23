"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import {
  submitOpportunityIntroAction,
  submitTravelIntroductionAction,
  type PartnerActionResult,
} from "@/app/actions/partner-actions";
import {
  PartnerCheckbox,
  PartnerFormMessage,
  PartnerInput,
  PartnerSubmitButton,
  PartnerTextarea,
} from "@/components/partners/PartnerFormControls";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";

function Honeypot() {
  return (
    <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label>
        Leave this field empty
        <input type="text" name="company_website" tabIndex={-1} autoComplete="off" />
      </label>
    </div>
  );
}

function SuccessMessage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="border border-black/10 bg-white p-8 sm:p-10">
      <h2 className="font-serif text-2xl font-normal tracking-tight text-black">{title}</h2>
      <p className="mt-4 font-sans text-sm leading-relaxed text-gray-mid">{children}</p>
      <p className="mt-6 font-sans text-sm">
        <Link href={ROUTES.home} className={PARTNER_LINK_CLASS}>
          Return to Ivara Hous
        </Link>
      </p>
    </div>
  );
}

function useIntroSubmit(action: (formData: FormData) => Promise<PartnerActionResult>) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await action(formData);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDone(true);
    });
  }

  return { error, done, isPending, onSubmit, hydrated };
}

export function TravelIntroForm() {
  const { error, done, isPending, onSubmit, hydrated } = useIntroSubmit(submitTravelIntroductionAction);

  if (done) {
    return (
      <SuccessMessage title="Thank you">
        Your request has reached Ivara Hous. A member of our team will contact you directly.
      </SuccessMessage>
    );
  }

  return (
    <form method="post" data-hydrated={hydrated ? "true" : "false"} onSubmit={onSubmit} className="relative space-y-6">
      <Honeypot />
      <div className="grid gap-6 sm:grid-cols-2">
        <PartnerInput label="Your name" name="travelerName" required autoComplete="name" maxLength={200} />
        <PartnerInput label="Email" name="travelerEmail" type="email" required autoComplete="email" spellCheck={false} />
        <PartnerInput label="Phone" name="travelerPhone" type="tel" autoComplete="tel" maxLength={60} />
        <PartnerInput label="Destination or region" name="destination" maxLength={300} />
        <PartnerInput label="Approximate dates" name="travelDates" maxLength={300} />
        <PartnerInput
          label="Date flexibility"
          name="flexibility"
          maxLength={300}
          hint="For example, flexible by a week or fixed."
        />
        <PartnerInput label="Travelers" name="partySize" maxLength={60} hint="Adults and children." />
        <PartnerInput label="Budget range" name="budgetRange" maxLength={120} />
      </div>
      <PartnerTextarea
        label="Preferences"
        name="preferences"
        rows={5}
        maxLength={3000}
        hint="Style of property, interests, accessibility needs, or anything else we should know."
      />
      <PartnerCheckbox
        name="followUpPermission"
        required
        label="I agree that Ivara Hous may contact me about this request."
      />
      <p className="font-sans text-xs leading-relaxed text-gray-mid">
        We use these details only to respond to your request. A partner who introduced you can see
        your first name, destination, and request status, but never your email or phone number.
      </p>

      {error && <PartnerFormMessage type="error">{error}</PartnerFormMessage>}
      <PartnerSubmitButton pending={isPending} pendingLabel="Sending…">
        Send Request
      </PartnerSubmitButton>
    </form>
  );
}

export function OpportunityIntroForm() {
  const { error, done, isPending, onSubmit, hydrated } = useIntroSubmit(submitOpportunityIntroAction);

  if (done) {
    return (
      <SuccessMessage title="Thank you">
        Your enquiry has reached Ivara Hous. A member of our team will be in touch to learn more.
      </SuccessMessage>
    );
  }

  return (
    <form method="post" data-hydrated={hydrated ? "true" : "false"} onSubmit={onSubmit} className="relative space-y-6">
      <Honeypot />
      <div className="grid gap-6 sm:grid-cols-2">
        <PartnerInput label="Company or brand" name="companyName" required maxLength={200} autoComplete="organization" />
        <PartnerInput label="Property (if applicable)" name="propertyName" maxLength={200} />
        <PartnerInput label="Your name" name="contactName" required autoComplete="name" maxLength={200} />
        <PartnerInput label="Work email" name="contactEmail" type="email" required autoComplete="email" spellCheck={false} />
        <PartnerInput label="Phone" name="contactPhone" type="tel" autoComplete="tel" maxLength={60} />
        <PartnerInput label="Budget range" name="budgetRange" maxLength={120} />
        <PartnerInput label="Timing" name="dates" maxLength={300} />
      </div>
      <PartnerTextarea
        label="What are you hoping to achieve?"
        name="needs"
        rows={4}
        maxLength={3000}
      />
      <PartnerTextarea
        label="Desired content or deliverables"
        name="deliverables"
        rows={3}
        maxLength={3000}
      />
      <PartnerCheckbox
        name="followUpPermission"
        required
        label="I agree that Ivara Hous may contact me about this enquiry."
      />
      <p className="font-sans text-xs leading-relaxed text-gray-mid">
        We use these details only to respond to your enquiry. The person who introduced you can see
        your company, contact name, and the status of this enquiry.
      </p>

      {error && <PartnerFormMessage type="error">{error}</PartnerFormMessage>}
      <PartnerSubmitButton pending={isPending} pendingLabel="Sending…">
        Send Enquiry
      </PartnerSubmitButton>
    </form>
  );
}
