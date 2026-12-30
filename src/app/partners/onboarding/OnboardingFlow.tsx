"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  acceptAgreementsAction,
  completeOnboardingAction,
  saveOnboardingStepAction,
  setUsernameAction,
  submitKnowledgeCheckAction,
} from "@/app/actions/partner-actions";
import {
  PartnerButton,
  PartnerCheckbox,
  PartnerFormMessage,
  PartnerInput,
  PartnerSelect,
  PartnerSubmitButton,
} from "@/components/partners/PartnerFormControls";
import { PartnerCountryField } from "@/components/partners/PartnerCountryField";
import { PartnerMoney } from "@/components/partners/PartnerMoney";
import { PartnerProgress } from "@/components/partners/PartnerProgress";
import {
  INTENDED_DIGITAL_COMMISSION_EXAMPLE,
  INTENDED_DIGITAL_COMMISSION_STATUS,
  INTENDED_DIGITAL_COMMISSION_SUMMARY,
} from "@/lib/partner/partner-compensation-copy";
import {
  PARTNER_ACTIVITY_OPTIONS,
  PARTNER_AGREEMENT_DEFINITIONS,
  PARTNER_CHANNEL_OPTIONS,
  PARTNER_COMMISSION_DISCLOSURE,
  PARTNER_ONBOARDING_STEPS,
  PARTNER_SCENARIOS,
  PARTNER_TIMEZONES,
} from "@/lib/partner/partner-onboarding-content";
import type { PublicKnowledgeCheckQuestion } from "@/lib/partner/partner-knowledge-check";
import type { CommissionRole } from "@/lib/partner/partner-types";

export type OnboardingOffer = {
  id: string;
  title: string;
  shortDescription: string;
  priceLabel: string;
  deliverables: string;
  approvedClaims: string;
  restrictions: string;
  commissionsEnabled: boolean;
};

export type OnboardingWorkedExample = {
  baseAmountCents: number;
  currency: string;
  shares: { role: CommissionRole; bps: number; amountCents: number }[];
  companyRetainedCents: number;
  holdDays: number;
  planName: string | null;
};

export type OnboardingInitial = {
  step: number;
  fullName: string;
  timezone: string;
  countryCode: string;
  activities: string[];
  channels: string[];
  offersAck: boolean;
  scenariosAck: boolean;
  compensationAck: boolean;
  payoutAck: boolean;
  knowledgePassed: boolean;
  knowledgeAttempts: number;
  agreementsAccepted: boolean;
};

type OnboardingFlowProps = {
  initial: OnboardingInitial;
  offers: OnboardingOffer[];
  questions: PublicKnowledgeCheckQuestion[];
  example: OnboardingWorkedExample;
  agreementVersions: { terms: string; privacy: string; marketingRules: string };
  enrollmentLabel: string;
  payoutLabel: string;
  payoutsEnabled: boolean;
};

const TOTAL = PARTNER_ONBOARDING_STEPS.length;

const ROLE_LABELS: Record<CommissionRole, { title: string; note: string }> = {
  direct: {
    title: "Selling partner",
    note: "30% of the qualifying customer sale. In this example, that is you.",
  },
  sponsor_l1: {
    title: "Direct sponsor",
    note: "5% of that same customer sale, only if a direct sponsor exists.",
  },
  sponsor_l2: {
    title: "Next sponsor",
    note: "2% of that same customer sale, only if the next sponsor exists.",
  },
};

function useStepRunner() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(task: () => Promise<string | null | void>) {
    setError(null);
    startTransition(async () => {
      const message = await task();
      if (message) setError(message);
    });
  }

  return { error, setError, pending, run };
}

function StepFrame({
  headingRef,
  step,
  title,
  intro,
  children,
}: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  step: number;
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby="onboarding-step-title" className="border border-black/10 bg-white p-6 sm:p-10">
      <p className="luxury-label mb-3 !text-gray-mid">
        Step {step} of {TOTAL}
      </p>
      <h2
        id="onboarding-step-title"
        ref={headingRef}
        tabIndex={-1}
        className="font-serif text-2xl font-normal tracking-tight text-black outline-none sm:text-3xl"
      >
        {title}
      </h2>
      {intro && (
        <p className="mt-4 max-w-prose font-sans text-sm leading-relaxed text-gray-mid sm:text-base">
          {intro}
        </p>
      )}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function StepActions({
  onBack,
  pending,
  continueLabel = "Save & Continue",
  hideContinue,
  disabled,
}: {
  onBack?: () => void;
  pending: boolean;
  continueLabel?: string;
  hideContinue?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="mt-10 flex flex-col-reverse gap-4 border-t border-black/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
      {onBack ? (
        <PartnerButton onClick={onBack} disabled={pending} variant="secondary">
          Back
        </PartnerButton>
      ) : (
        <span />
      )}
      {!hideContinue && (
        <PartnerSubmitButton pending={pending || Boolean(disabled)} pendingLabel={pending ? "Saving…" : continueLabel}>
          {continueLabel}
        </PartnerSubmitButton>
      )}
    </div>
  );
}

export function OnboardingFlow({
  initial,
  offers,
  questions,
  example,
  agreementVersions,
  enrollmentLabel,
  payoutLabel,
  payoutsEnabled,
}: OnboardingFlowProps) {
  const startStep = Math.min(Math.max(initial.step, 1), TOTAL);
  const [step, setStep] = useState(startStep);
  const [reached, setReached] = useState(startStep);
  const [data, setData] = useState(initial);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const hasMounted = useRef(false);

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    headingRef.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  function goTo(next: number) {
    const clamped = Math.min(Math.max(next, 1), TOTAL);
    setStep(clamped);
    setReached((current) => Math.max(current, clamped));
  }

  const back = step > 1 ? () => setStep(step - 1) : undefined;
  const stepMeta = PARTNER_ONBOARDING_STEPS[step - 1]!;
  const frame = { headingRef, step, title: stepMeta.title };

  return (
    <div className="space-y-8">
      <div>
        <p className="luxury-label mb-3 !text-gray-mid">Partner onboarding</p>
        <h1 className="font-serif text-3xl font-normal tracking-tight text-black sm:text-4xl">
          Let&apos;s get you set up
        </h1>
        <p className="mt-3 font-sans text-sm text-gray-mid">
          Your progress is saved after every step. You can leave and come back at any time.
        </p>
      </div>

      <PartnerProgress
        label="Onboarding progress"
        value={step}
        max={TOTAL}
        caption={`Step ${step} of ${TOTAL}: ${stepMeta.title}`}
      />

      {step === 1 && (
        <WelcomeStep {...frame} enrollmentLabel={enrollmentLabel} onContinue={() => goTo(2)} />
      )}
      {step === 2 && (
        <ProfileStep
          {...frame}
          data={data}
          onSaved={(patch) => {
            setData((prev) => ({ ...prev, ...patch }));
            goTo(3);
          }}
          onBack={back}
        />
      )}
      {step === 3 && (
        <CountryStep
          {...frame}
          data={data}
          onSaved={(countryCode) => {
            setData((prev) => ({ ...prev, countryCode }));
            goTo(4);
          }}
          onBack={back}
        />
      )}
      {step === 4 && (
        <ActivitiesStep
          {...frame}
          data={data}
          onSaved={(activities, channels) => {
            setData((prev) => ({ ...prev, activities, channels }));
            goTo(5);
          }}
          onBack={back}
        />
      )}
      {step === 5 && (
        <OffersStep
          {...frame}
          offers={offers}
          acknowledged={data.offersAck}
          onSaved={() => {
            setData((prev) => ({ ...prev, offersAck: true }));
            goTo(6);
          }}
          onBack={back}
        />
      )}
      {step === 6 && (
        <ScenariosStep
          {...frame}
          acknowledged={data.scenariosAck}
          onSaved={() => {
            setData((prev) => ({ ...prev, scenariosAck: true }));
            goTo(7);
          }}
          onBack={back}
        />
      )}
      {step === 7 && (
        <KnowledgeStep
          {...frame}
          questions={questions}
          alreadyPassed={data.knowledgePassed}
          onPassed={() => setData((prev) => ({ ...prev, knowledgePassed: true }))}
          onContinue={() => goTo(8)}
          onBack={back}
        />
      )}
      {step === 8 && (
        <CompensationStep
          {...frame}
          example={example}
          acknowledged={data.compensationAck}
          onSaved={() => {
            setData((prev) => ({ ...prev, compensationAck: true }));
            goTo(9);
          }}
          onBack={back}
        />
      )}
      {step === 9 && (
        <AgreementsStep
          {...frame}
          versions={agreementVersions}
          alreadyAccepted={data.agreementsAccepted}
          onSaved={() => {
            setData((prev) => ({ ...prev, agreementsAccepted: true }));
            goTo(10);
          }}
          onBack={back}
        />
      )}
      {step === 10 && (
        <PayoutNoticeStep
          {...frame}
          label={payoutLabel}
          payoutsEnabled={payoutsEnabled}
          acknowledged={data.payoutAck}
          onSaved={() => {
            setData((prev) => ({ ...prev, payoutAck: true }));
            goTo(11);
          }}
          onBack={back}
        />
      )}
      {step === 11 && <EnterStep {...frame} data={data} onBack={back} reached={reached} />}
    </div>
  );
}

type FrameProps = {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  step: number;
  title: string;
};

// ---------------------------------------------------------------------------

function WelcomeStep({
  onContinue,
  enrollmentLabel,
  ...frame
}: FrameProps & { onContinue: () => void; enrollmentLabel: string }) {
  const runner = useStepRunner();

  return (
    <StepFrame
      {...frame}
      title="Welcome to the Partner Platform"
      intro="This short setup explains what you may share, how commissions work, and the rules that protect customers and the Ivara Hous brand."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          runner.run(async () => {
            const result = await saveOnboardingStepAction({ step: 1 });
            if (!result.ok) return result.error;
            onContinue();
          });
        }}
      >
        <ul className="space-y-3 font-sans text-sm leading-relaxed text-gray-mid">
          <li>— It takes about ten minutes. Progress is saved as you go.</li>
          <li>— {enrollmentLabel}</li>
          <li>— Links and customer attribution unlock once you complete every step.</li>
          <li>— Earnings are not guaranteed, and live payouts are not currently enabled.</li>
        </ul>
        {runner.error && (
          <div className="mt-6">
            <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>
          </div>
        )}
        <StepActions pending={runner.pending} continueLabel="Begin" />
      </form>
    </StepFrame>
  );
}

function ProfileStep({
  data,
  onSaved,
  onBack,
  ...frame
}: FrameProps & {
  data: OnboardingInitial;
  onSaved: (patch: { fullName: string; timezone: string }) => void;
  onBack?: () => void;
}) {
  const runner = useStepRunner();

  return (
    <StepFrame {...frame} intro="Confirm how your name appears and where you are based.">
      <form
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const fullName = String(form.get("fullName") ?? "");
          const timezone = String(form.get("timezone") ?? "");
          const username = String(form.get("username") ?? "").trim();
          runner.run(async () => {
            const result = await saveOnboardingStepAction({ step: 2, fullName, timezone });
            if (!result.ok) return result.error;
            if (username) {
              const usernameResult = await setUsernameAction(form);
              if (!usernameResult.ok && !usernameResult.error.includes("not ready")) {
                return usernameResult.error;
              }
            }
            onSaved({ fullName: fullName.trim(), timezone });
          });
        }}
      >
        <PartnerInput
          label="Full name"
          name="fullName"
          type="text"
          autoComplete="name"
          required
          minLength={2}
          defaultValue={data.fullName}
        />
        <PartnerInput
          label="Username"
          name="username"
          autoComplete="off"
          spellCheck={false}
          maxLength={24}
          hint="Optional for now. 3–24 letters, numbers, and single hyphens. You can change it later in Settings."
        />
        <PartnerSelect
          label="Timezone"
          name="timezone"
          required
          defaultValue={data.timezone}
          options={PARTNER_TIMEZONES.map((zone) => ({
            value: zone,
            label: zone.replace(/_/g, " "),
          }))}
        />
        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}
        <StepActions pending={runner.pending} onBack={onBack} />
      </form>
    </StepFrame>
  );
}

function CountryStep({
  data,
  onSaved,
  onBack,
  ...frame
}: FrameProps & {
  data: OnboardingInitial;
  onSaved: (countryCode: string) => void;
  onBack?: () => void;
}) {
  const runner = useStepRunner();

  return (
    <StepFrame
      {...frame}
      intro="Tell us where you are. Sharing a location does not activate an earning account or confirm that a payout can be sent there."
    >
      <form
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          const countryCode = String(new FormData(event.currentTarget).get("countryCode") ?? "");
          runner.run(async () => {
            const result = await saveOnboardingStepAction({ step: 3, countryCode });
            if (!result.ok) return result.error;
            onSaved(countryCode.toUpperCase());
          });
        }}
      >
        <PartnerCountryField
          label="Country or territory"
          name="countryCode"
          required
          defaultValue={data.countryCode}
        />
        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}
        <StepActions pending={runner.pending} onBack={onBack} />
      </form>
    </StepFrame>
  );
}

function ActivitiesStep({
  data,
  onSaved,
  onBack,
  ...frame
}: FrameProps & {
  data: OnboardingInitial;
  onSaved: (activities: string[], channels: string[]) => void;
  onBack?: () => void;
}) {
  const runner = useStepRunner();

  return (
    <StepFrame
      {...frame}
      intro="Tell us how you expect to help. This is for planning only. It doesn't limit what you can do later."
    >
      <form
        className="space-y-8"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const activities = form.getAll("activities").map(String);
          const channels = form.getAll("channels").map(String);
          runner.run(async () => {
            const result = await saveOnboardingStepAction({ step: 4, activities, channels });
            if (!result.ok) return result.error;
            onSaved(activities, channels);
          });
        }}
      >
        <fieldset className="space-y-4">
          <legend className="mb-3 font-sans text-sm font-medium text-black">
            How do you plan to help? <span className="text-gray-mid">(choose at least one)</span>
          </legend>
          {PARTNER_ACTIVITY_OPTIONS.map((option) => (
            <PartnerCheckbox
              key={option.value}
              name="activities"
              value={option.value}
              label={option.label}
              defaultChecked={data.activities.includes(option.value)}
            />
          ))}
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="mb-3 font-sans text-sm font-medium text-black">
            Where would you share? <span className="font-normal text-gray-mid">(optional)</span>
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {PARTNER_CHANNEL_OPTIONS.map((option) => (
              <PartnerCheckbox
                key={option.value}
                name="channels"
                value={option.value}
                label={option.label}
                defaultChecked={data.channels.includes(option.value)}
              />
            ))}
          </div>
        </fieldset>

        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}
        <StepActions pending={runner.pending} onBack={onBack} />
      </form>
    </StepFrame>
  );
}

function OffersStep({
  offers,
  acknowledged,
  onSaved,
  onBack,
  ...frame
}: FrameProps & {
  offers: OnboardingOffer[];
  acknowledged: boolean;
  onSaved: () => void;
  onBack?: () => void;
}) {
  const runner = useStepRunner();
  const [checked, setChecked] = useState(acknowledged);

  return (
    <StepFrame
      {...frame}
      intro="These are the only offers you may introduce, and the claims you may use when you do."
    >
      <div className="space-y-6">
        {offers.length === 0 && (
          <p className="font-sans text-sm text-gray-mid">
            No offers are published yet. You can still continue; offers will appear in your
            dashboard once available.
          </p>
        )}
        {offers.map((offer) => (
          <article key={offer.id} className="border border-black/10 p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-serif text-xl font-normal tracking-tight text-black">
                {offer.title}
              </h3>
              <p className="font-sans text-xs uppercase tracking-nav text-gray-mid">
                {offer.priceLabel}
              </p>
            </div>
            <p className="mt-3 font-sans text-sm leading-relaxed text-gray-mid">
              {offer.shortDescription}
            </p>
            <dl className="mt-4 space-y-3 font-sans text-sm leading-relaxed">
              {offer.approvedClaims && (
                <div>
                  <dt className="font-medium text-black">You may say</dt>
                  <dd className="text-gray-mid">{offer.approvedClaims}</dd>
                </div>
              )}
              {offer.restrictions && (
                <div>
                  <dt className="font-medium text-black">Please don&apos;t</dt>
                  <dd className="text-gray-mid">{offer.restrictions}</dd>
                </div>
              )}
              <div>
                <dt className="font-medium text-black">Commissions</dt>
                <dd className="text-gray-mid">
                  {offer.commissionsEnabled
                    ? "Enabled for eligible verified purchases."
                    : "Not enabled yet. Introductions are tracked, but no commission is calculated until Ivara confirms the arrangement."}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <form
        className="mt-8 space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          runner.run(async () => {
            const result = await saveOnboardingStepAction({ step: 5, acknowledged: checked as true });
            if (!result.ok) return result.error;
            onSaved();
          });
        }}
      >
        <PartnerCheckbox
          checked={checked}
          onChange={setChecked}
          required
          label="I have reviewed these offers and will use only the approved claims."
        />
        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}
        <StepActions pending={runner.pending} onBack={onBack} />
      </form>
    </StepFrame>
  );
}

function ScenariosStep({
  acknowledged,
  onSaved,
  onBack,
  ...frame
}: FrameProps & { acknowledged: boolean; onSaved: () => void; onBack?: () => void }) {
  const runner = useStepRunner();
  const [checked, setChecked] = useState(acknowledged);

  return (
    <StepFrame
      {...frame}
      intro="Real conversations rarely follow a script. These examples show the tone and boundaries we expect."
    >
      <div className="space-y-6">
        {PARTNER_SCENARIOS.map((scenario) => (
          <article key={scenario.id} className="border border-black/10 p-5 sm:p-6">
            <h3 className="font-serif text-lg font-normal text-black">{scenario.situation}</h3>
            <dl className="mt-4 space-y-3 font-sans text-sm leading-relaxed">
              <div>
                <dt className="font-medium text-black">A good response</dt>
                <dd className="text-gray-mid">{scenario.say}</dd>
              </div>
              <div>
                <dt className="font-medium text-black">Avoid</dt>
                <dd className="text-gray-mid">{scenario.avoid}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <form
        className="mt-8 space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          runner.run(async () => {
            const result = await saveOnboardingStepAction({ step: 6, acknowledged: checked as true });
            if (!result.ok) return result.error;
            onSaved();
          });
        }}
      >
        <PartnerCheckbox
          checked={checked}
          onChange={setChecked}
          required
          label="I understand these boundaries."
        />
        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}
        <StepActions pending={runner.pending} onBack={onBack} />
      </form>
    </StepFrame>
  );
}

function KnowledgeStep({
  questions,
  alreadyPassed,
  onPassed,
  onContinue,
  onBack,
  ...frame
}: FrameProps & {
  questions: PublicKnowledgeCheckQuestion[];
  alreadyPassed: boolean;
  onPassed: () => void;
  onContinue: () => void;
  onBack?: () => void;
}) {
  const runner = useStepRunner();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [results, setResults] = useState<
    Record<string, { correct: boolean; explanation: string }> | null
  >(null);
  const [summary, setSummary] = useState<{ correctCount: number; total: number } | null>(null);
  const [passed, setPassed] = useState(alreadyPassed);

  const unanswered = questions.filter((question) => !answers[question.id]).length;

  return (
    <StepFrame
      {...frame}
      intro="Answer every question. You can retry as many times as you like. Each answer includes a short explanation."
    >
      {passed && !results && (
        <div className="mb-8">
          <PartnerFormMessage type="info">
            You&apos;ve already passed the knowledge check. You can continue, or review it again.
          </PartnerFormMessage>
        </div>
      )}

      <form
        className="space-y-8"
        onSubmit={(event) => {
          event.preventDefault();
          if (unanswered > 0) {
            runner.setError("Answer every question before checking.");
            return;
          }
          runner.run(async () => {
            const result = await submitKnowledgeCheckAction(answers);
            if (!result.ok) return result.error;
            setResults(
              Object.fromEntries(
                result.results.map((row) => [
                  row.questionId,
                  { correct: row.correct, explanation: row.explanation },
                ])
              )
            );
            setSummary({ correctCount: result.correctCount, total: result.total });
            if (result.passed) {
              setPassed(true);
              onPassed();
            }
          });
        }}
      >
        {questions.map((question, index) => {
          const result = results?.[question.id];
          return (
            <fieldset key={question.id} className="space-y-3">
              <legend className="font-sans text-sm font-medium leading-relaxed text-black">
                {index + 1}. {question.prompt}
              </legend>
              <div className="space-y-2">
                {question.options.map((option) => {
                  const inputId = `${question.id}-${option.id}`;
                  return (
                    <div key={option.id} className="flex items-start gap-3">
                      <input
                        id={inputId}
                        type="radio"
                        name={question.id}
                        value={option.id}
                        checked={answers[question.id] === option.id}
                        onChange={() => {
                          setAnswers((prev) => ({ ...prev, [question.id]: option.id }));
                          setResults((prev) => {
                            if (!prev?.[question.id]) return prev;
                            const next = { ...prev };
                            delete next[question.id];
                            return next;
                          });
                        }}
                        className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                      />
                      <label
                        htmlFor={inputId}
                        className="cursor-pointer font-sans text-sm leading-relaxed text-black"
                      >
                        {option.label}
                      </label>
                    </div>
                  );
                })}
              </div>
              {result && (
                <p
                  className={`border-l-2 py-1 pl-4 font-sans text-sm leading-relaxed ${
                    result.correct ? "border-black text-black" : "border-red-700 text-red-700"
                  }`}
                >
                  <span className="font-medium">{result.correct ? "Correct. " : "Not quite. "}</span>
                  {result.explanation}
                </p>
              )}
            </fieldset>
          );
        })}

        <div aria-live="polite">
          {summary && (
            <PartnerFormMessage type={passed ? "success" : "error"}>
              {passed
                ? `All ${summary.total} answered correctly. You can continue.`
                : `${summary.correctCount} of ${summary.total} correct. Review the explanations, change your answers, and check again.`}
            </PartnerFormMessage>
          )}
        </div>
        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}

        <div className="flex flex-col-reverse gap-4 border-t border-black/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
          {onBack ? (
            <PartnerButton onClick={onBack} disabled={runner.pending}>
              Back
            </PartnerButton>
          ) : (
            <span />
          )}
          <div className="flex flex-col gap-3 sm:flex-row">
            <PartnerSubmitButton
              pending={runner.pending}
              pendingLabel="Checking…"
              variant={passed ? "secondary" : "primary"}
            >
              {results ? "Check Again" : "Check Answers"}
            </PartnerSubmitButton>
            {passed && (
              <PartnerButton variant="primary" onClick={onContinue}>
                Continue
              </PartnerButton>
            )}
          </div>
        </div>
      </form>
    </StepFrame>
  );
}

function CompensationStep({
  example,
  acknowledged,
  onSaved,
  onBack,
  ...frame
}: FrameProps & {
  example: OnboardingWorkedExample;
  acknowledged: boolean;
  onSaved: () => void;
  onBack?: () => void;
}) {
  const runner = useStepRunner();
  const [checked, setChecked] = useState(acknowledged);

  return (
    <StepFrame
      {...frame}
      intro="This is the intended digital-product structure, using the 40-Day Creator Development Plan as the example."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-left font-sans text-sm">
          <caption className="mb-3 text-left font-sans text-sm text-gray-mid">
            Worked example: one {" "}
            <PartnerMoney cents={example.baseAmountCents} currency={example.currency} /> sale
            {example.planName ? ` under “${example.planName}”` : ""}
          </caption>
          <thead>
            <tr className="border-b border-black/20 text-black">
              <th scope="col" className="py-3 pr-4 font-medium">
                Who
              </th>
              <th scope="col" className="py-3 pr-4 font-medium">
                Rate
              </th>
              <th scope="col" className="py-3 text-right font-medium">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {example.shares.map((share) => (
              <tr key={share.role} className="border-b border-black/10 align-top">
                <th scope="row" className="py-4 pr-4 font-normal text-black">
                  {ROLE_LABELS[share.role].title}
                  <span className="mt-1 block text-xs text-gray-mid">
                    {ROLE_LABELS[share.role].note}
                  </span>
                </th>
                <td className="py-4 pr-4 text-gray-mid">{share.bps / 100}%</td>
                <td className="py-4 text-right text-black">
                  <PartnerMoney cents={share.amountCents} currency={example.currency} />
                </td>
              </tr>
            ))}
            <tr className="align-top">
              <th scope="row" className="py-4 pr-4 font-normal text-black">
                Remains with Ivara before expenses
                <span className="mt-1 block text-xs text-gray-mid">
                  What is left after the selling partner and both sponsors are paid.
                </span>
              </th>
              <td className="py-4 pr-4 text-gray-mid">—</td>
              <td className="py-4 text-right text-black">
                <PartnerMoney cents={example.companyRetainedCents} currency={example.currency} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-8 space-y-4 font-sans text-sm leading-relaxed text-gray-mid">
        <p className="text-black">{INTENDED_DIGITAL_COMMISSION_SUMMARY}</p>
        <p>{INTENDED_DIGITAL_COMMISSION_EXAMPLE}</p>
        <p>
          Recruiting is optional. You can earn the selling-partner commission without inviting
          another partner. Enrollment itself generates no commission. Sponsor commissions are
          calculated on the customer sale. They do not apply to another person’s commission
          payments. There are no additional paid levels.
        </p>
        <p>
          The percentage applies to the amount collected for the digital product, after discounts
          and excluding tax. It does not apply to a trip price or a campaign budget. A new
          commission stays pending for about {example.holdDays} days. A refund reverses the related
          commission. Purchases you make yourself are excluded.
        </p>
      </div>

      <p className="mt-6 border border-black/15 bg-[#fafafa] p-5 font-sans text-sm leading-relaxed text-black">
        {INTENDED_DIGITAL_COMMISSION_STATUS}
      </p>

      <p className="mt-6 border-l-2 border-black pl-4 font-sans text-sm leading-relaxed text-black">
        {PARTNER_COMMISSION_DISCLOSURE}
      </p>

      <form
        className="mt-8 space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          runner.run(async () => {
            const result = await saveOnboardingStepAction({ step: 8, acknowledged: checked as true });
            if (!result.ok) return result.error;
            onSaved();
          });
        }}
      >
        <PartnerCheckbox
          checked={checked}
          onChange={setChecked}
          required
          label="I understand that earnings are not guaranteed and that inviting others does not create income."
        />
        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}
        <StepActions pending={runner.pending} onBack={onBack} />
      </form>
    </StepFrame>
  );
}

function AgreementsStep({
  versions,
  alreadyAccepted,
  onSaved,
  onBack,
  ...frame
}: FrameProps & {
  versions: { terms: string; privacy: string; marketingRules: string };
  alreadyAccepted: boolean;
  onSaved: () => void;
  onBack?: () => void;
}) {
  const runner = useStepRunner();
  const [accepted, setAccepted] = useState({
    terms: alreadyAccepted,
    privacy: alreadyAccepted,
    marketingRules: alreadyAccepted,
  });

  return (
    <StepFrame
      {...frame}
      intro="Please read each summary and accept. Each acceptance is recorded against the version shown."
    >
      <form
        className="space-y-8"
        onSubmit={(event) => {
          event.preventDefault();
          runner.run(async () => {
            const result = await acceptAgreementsAction(accepted);
            if (!result.ok) return result.error;
            onSaved();
          });
        }}
      >
        {PARTNER_AGREEMENT_DEFINITIONS.map((agreement) => (
          <fieldset key={agreement.key} className="border border-black/10 p-5 sm:p-6">
            <legend className="px-2 font-serif text-lg font-normal text-black">
              {agreement.title}{" "}
              <span className="font-sans text-xs text-gray-mid">
                (version {versions[agreement.key]})
              </span>
            </legend>
            <ul className="mb-5 mt-1 space-y-2 font-sans text-sm leading-relaxed text-gray-mid">
              {agreement.summary.map((line) => (
                <li key={line}>— {line}</li>
              ))}
            </ul>
            <PartnerCheckbox
              checked={accepted[agreement.key]}
              onChange={(value) => setAccepted((prev) => ({ ...prev, [agreement.key]: value }))}
              required
              label={`I accept the ${agreement.title}.`}
            />
          </fieldset>
        ))}
        <p className="font-sans text-xs leading-relaxed text-gray-mid">
          These are draft summaries. The full agreements are confirmed before an earning account is activated.
        </p>
        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}
        <StepActions pending={runner.pending} onBack={onBack} continueLabel="Accept & Continue" />
      </form>
    </StepFrame>
  );
}

function PayoutNoticeStep({
  label,
  payoutsEnabled,
  acknowledged,
  onSaved,
  onBack,
  ...frame
}: FrameProps & {
  label: string;
  payoutsEnabled: boolean;
  acknowledged: boolean;
  onSaved: () => void;
  onBack?: () => void;
}) {
  const runner = useStepRunner();
  const [checked, setChecked] = useState(acknowledged);

  return (
    <StepFrame
      {...frame}
      intro="Commission statuses are recorded from the start. A recorded commission is not a payment."
    >
      <div className="border border-black/15 bg-[#fafafa] p-5 sm:p-6">
        <p className="font-sans text-sm leading-relaxed text-black">{label}</p>
        {!payoutsEnabled && (
          <p className="mt-3 font-sans text-sm leading-relaxed text-gray-mid">
            Payout details are not collected yet. Before any payment, Ivara confirms eligibility
            and payout availability in your country and verifies your payout details.
          </p>
        )}
      </div>

      <form
        className="mt-8 space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          runner.run(async () => {
            const result = await saveOnboardingStepAction({ step: 10, acknowledged: checked as true });
            if (!result.ok) return result.error;
            onSaved();
          });
        }}
      >
        <PartnerCheckbox
          checked={checked}
          onChange={setChecked}
          required
          label={
            payoutsEnabled
              ? "I understand payouts require verification before any funds are sent."
              : "I understand payouts are not currently available."
          }
        />
        {runner.error && <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>}
        <StepActions pending={runner.pending} onBack={onBack} />
      </form>
    </StepFrame>
  );
}

function EnterStep({
  data,
  onBack,
  reached,
  ...frame
}: FrameProps & { data: OnboardingInitial; onBack?: () => void; reached: number }) {
  const runner = useStepRunner();
  const checklist = [
    { label: "Profile and country", done: Boolean(data.fullName && data.countryCode) },
    { label: "Offers and conversation guidance reviewed", done: data.offersAck && data.scenariosAck },
    { label: "Knowledge check passed", done: data.knowledgePassed },
    { label: "Compensation reviewed", done: data.compensationAck },
    { label: "Agreements accepted", done: data.agreementsAccepted },
    { label: "Payout status acknowledged", done: data.payoutAck },
  ];
  const ready = checklist.every((item) => item.done) && reached >= TOTAL;

  return (
    <StepFrame
      {...frame}
      title="You're ready"
      intro="Review your setup, then enter your dashboard. Your personal links will be available immediately."
    >
      <ul className="space-y-3 font-sans text-sm">
        {checklist.map((item) => (
          <li key={item.label} className="flex items-start gap-3">
            <span aria-hidden className="text-black">
              {item.done ? "●" : "○"}
            </span>
            <span className={item.done ? "text-black" : "text-gray-mid"}>
              {item.label}
              <span className="sr-only">{item.done ? " — complete" : " — incomplete"}</span>
            </span>
          </li>
        ))}
      </ul>

      <form
        className="mt-8"
        onSubmit={(event) => {
          event.preventDefault();
          runner.run(async () => {
            // Redirects to the dashboard on success; only returns when something is missing.
            const result = await completeOnboardingAction();
            if (result && !result.ok) return result.error;
          });
        }}
      >
        {!ready && (
          <PartnerFormMessage type="info">
            Some earlier steps are incomplete. Use Back to finish them.
          </PartnerFormMessage>
        )}
        {runner.error && (
          <div className="mt-4">
            <PartnerFormMessage type="error">{runner.error}</PartnerFormMessage>
          </div>
        )}
        <StepActions
          pending={runner.pending}
          disabled={!ready}
          onBack={onBack}
          continueLabel="Enter Dashboard"
        />
      </form>
    </StepFrame>
  );
}
