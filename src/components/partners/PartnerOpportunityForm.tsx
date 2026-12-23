"use client";

import { useRef, useState, useTransition } from "react";
import { createOpportunityAction } from "@/app/actions/partner-actions";
import {
  PartnerCheckbox,
  PartnerFormMessage,
  PartnerInput,
  PartnerSubmitButton,
  PartnerTextarea,
} from "@/components/partners/PartnerFormControls";

export function PartnerOpportunityForm({ ownershipDays }: { ownershipDays: number }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      ref={formRef}
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSuccess(null);
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await createOpportunityAction(formData);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          formRef.current?.reset();
          setSuccess(
            result.duplicateReview
              ? "Registered. It overlaps with an existing registration, so Ivara Hous will review ownership and let you know."
              : `Registered. You hold this introduction for ${ownershipDays} days while Ivara Hous follows up.`
          );
        });
      }}
    >
      <div className="grid gap-6 sm:grid-cols-2">
        <PartnerInput label="Company or brand" name="companyName" required maxLength={200} />
        <PartnerInput label="Property (if applicable)" name="propertyName" maxLength={200} />
        <PartnerInput label="Contact name" name="contactName" required autoComplete="off" maxLength={200} />
        <PartnerInput label="Contact email" name="contactEmail" type="email" required autoComplete="off" />
        <PartnerInput label="Contact phone" name="contactPhone" type="tel" autoComplete="off" maxLength={60} />
        <PartnerInput
          label="How you know them"
          name="contactSource"
          maxLength={300}
          hint="For example, a previous collaboration or a mutual contact."
        />
      </div>
      <PartnerTextarea
        label="What they may need"
        name="needs"
        rows={4}
        maxLength={3000}
        hint="Goals, seasonality, or the kind of creator content they're exploring."
      />
      <div className="grid gap-6 sm:grid-cols-2">
        <PartnerInput label="Budget range" name="budgetRange" maxLength={120} />
        <PartnerInput label="Timing" name="dates" maxLength={300} />
      </div>
      <PartnerTextarea label="Desired deliverables" name="deliverables" rows={3} maxLength={3000} />
      <PartnerTextarea
        label="Creator suggestions"
        name="creatorSuggestions"
        rows={3}
        maxLength={3000}
        hint="Suggestions are welcome, but Ivara Hous decides creator participation."
      />
      <PartnerCheckbox
        name="permissionConfirmed"
        required
        label="I have permission to share these contact details with Ivara Hous, and I have not made promises about pricing, creators, or results."
      />

      {error && <PartnerFormMessage type="error">{error}</PartnerFormMessage>}
      {success && <PartnerFormMessage type="success">{success}</PartnerFormMessage>}

      <PartnerSubmitButton pending={isPending} pendingLabel="Registering…">
        Register Opportunity
      </PartnerSubmitButton>
    </form>
  );
}
