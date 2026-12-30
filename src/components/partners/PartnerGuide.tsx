"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { savePartnerGuideAction } from "@/app/actions/partner-actions";
import { PARTNER_PRIMARY_LINK_CLASS, PARTNER_SECONDARY_LINK_CLASS } from "@/components/partners/PartnerPageHeader";

export type GuideChecklistItem = {
  id: string;
  label: string;
  detail: string;
  href: string;
  done: boolean;
};

function guideSteps(publicEnrollmentOpen: boolean) {
  return [
    {
      title: "This is a private workspace",
      body: publicEnrollmentOpen
        ? "You introduce people to Ivara Hous. You do not book travel, approve creators, or send payouts from here. Joining does not activate live charges or payouts."
        : "You introduce people to Ivara Hous. You do not book travel, approve creators, or send payouts from here. Public enrollment is off.",
    },
    {
      title: "Choose a username",
      body: "Example: ada-lane. It becomes the public part of your links. Your internal partner ID and existing referral code never change.",
    },
    {
      title: "Three things you can share",
      body: "The Creator Development System is a paid plan. Travel is an introduction Ivara Hous follows up on. Hospitality is a prospect registration, not a sale.",
    },
    {
      title: "Links record the visit",
      body: publicEnrollmentOpen
        ? "A working link sets a private cookie and attributes a later eligible purchase or inquiry to you. Sponsor attribution is preserved when a valid invitation or username is provided."
        : "A working link sets a private cookie and attributes a later eligible purchase or inquiry to you. Invitation links still require a founder code.",
    },
    {
      title: "Earnings are recorded, not promised",
      body: "Open a commission to see the sale, rate, and status. Any sample on the earnings page is hypothetical and uses the current rules.",
    },
    {
      title: "Use approved materials",
      body: "Resources list the claims you may use. If a file is missing, it is marked as not uploaded. Do not invent results or perks.",
    },
  ] as const;
}

export function PartnerGuide({
  initialStep,
  showTour,
  showChecklist,
  checklist,
  publicEnrollmentOpen = false,
}: {
  initialStep: number;
  showTour: boolean;
  showChecklist: boolean;
  checklist: GuideChecklistItem[];
  publicEnrollmentOpen?: boolean;
}) {
  const STEPS = guideSteps(publicEnrollmentOpen);
  const [tourOpen, setTourOpen] = useState(showTour);
  const [checklistOpen, setChecklistOpen] = useState(showChecklist);
  const [step, setStep] = useState(Math.min(Math.max(initialStep, 0), STEPS.length - 1));
  const [isPending, startTransition] = useTransition();

  function persist(input: Parameters<typeof savePartnerGuideAction>[0], after?: () => void) {
    startTransition(async () => {
      await savePartnerGuideAction(input);
      after?.();
    });
  }

  const current = STEPS[step];

  return (
    <div className="mb-8 space-y-6">
      {tourOpen && current && (
        <section className="border border-black/10 bg-white p-6 sm:p-8" aria-labelledby="partner-tour-title">
          <p className="font-sans text-xs uppercase tracking-nav text-gray-mid">
            Tour {step + 1} of {STEPS.length}
          </p>
          <div
            className="mt-4 h-1 bg-black/10"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-valuenow={step + 1}
            aria-label="Tour progress"
          >
            <div className="h-full bg-black" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
          </div>
          <h2 id="partner-tour-title" className="mt-5 font-serif text-2xl font-normal text-black">
            {current.title}
          </h2>
          <p className="mt-3 max-w-prose font-sans text-sm leading-relaxed text-gray-mid">{current.body}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={step === 0 || isPending}
              onClick={() => {
                const next = Math.max(0, step - 1);
                setStep(next);
                persist({ step: next });
              }}
              className={PARTNER_SECONDARY_LINK_CLASS}
            >
              Back
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                if (step >= STEPS.length - 1) {
                  persist({ completed: true, step }, () => setTourOpen(false));
                  setChecklistOpen(true);
                  return;
                }
                const next = step + 1;
                setStep(next);
                persist({ step: next });
              }}
              className={PARTNER_PRIMARY_LINK_CLASS}
            >
              {step >= STEPS.length - 1 ? "Finish" : "Next"}
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => persist({ skipped: true, step }, () => setTourOpen(false))}
              className="px-3 py-3 font-sans text-xs uppercase tracking-nav text-gray-mid underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
            >
              Skip Tour
            </button>
          </div>
        </section>
      )}

      {!tourOpen && (
        <button
          type="button"
          onClick={() => {
            setStep(0);
            setTourOpen(true);
            persist({ replay: true });
          }}
          className="font-sans text-xs uppercase tracking-nav text-black underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          Replay Tour
        </button>
      )}

      {checklistOpen && !tourOpen && (
        <section className="border border-black/10 bg-white p-6 sm:p-8" aria-labelledby="partner-checklist">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 id="partner-checklist" className="font-serif text-2xl font-normal text-black">
              First steps
            </h2>
            <button
              type="button"
              onClick={() => persist({ dismissChecklist: true }, () => setChecklistOpen(false))}
              className="font-sans text-xs uppercase tracking-nav text-gray-mid underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
            >
              Dismiss
            </button>
          </div>
          <ol className="mt-5 space-y-4">
            {checklist.map((item) => (
              <li key={item.id} className="font-sans text-sm">
                <Link href={item.href} className="text-black underline underline-offset-4">
                  {item.done ? "Done" : "Open"} — {item.label}
                </Link>
                <p className="mt-1 text-gray-mid">{item.detail}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
