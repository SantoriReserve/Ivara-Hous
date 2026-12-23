"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createSupportTicketAction } from "@/app/actions/partner-actions";
import {
  PartnerFormMessage,
  PartnerInput,
  PartnerSelect,
  PartnerSubmitButton,
  PartnerTextarea,
} from "@/components/partners/PartnerFormControls";
import { SUPPORT_CATEGORY_OPTIONS } from "@/lib/partner/partner-support-options";

export function PartnerSupportForm() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      ref={formRef}
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSuccess(false);
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await createSupportTicketAction(formData);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          formRef.current?.reset();
          setSuccess(true);
          router.refresh();
        });
      }}
    >
      <PartnerSelect
        label="Topic"
        name="category"
        required
        defaultValue="general"
        options={SUPPORT_CATEGORY_OPTIONS}
      />
      <PartnerInput label="Subject" name="subject" required maxLength={200} minLength={3} />
      <PartnerTextarea
        label="How can we help?"
        name="body"
        required
        rows={6}
        maxLength={5000}
        hint="Please don't include passwords or full payment details."
      />
      {error && <PartnerFormMessage type="error">{error}</PartnerFormMessage>}
      {success && (
        <PartnerFormMessage type="success">
          Thank you. Your request was received, and we&apos;ll reply by email.
        </PartnerFormMessage>
      )}
      <PartnerSubmitButton pending={isPending} pendingLabel="Sending…">
        Send Request
      </PartnerSubmitButton>
    </form>
  );
}
