import { Button } from "@/components/ui/Button";
import { ROUTES } from "@/lib/constants";

export function CompleteAssessmentPrompt() {
  return (
    <div className="border border-black/10 bg-black/5 p-8 text-center">
      <p className="luxury-label mb-3 text-gray-muted">Assessment Required</p>
      <h3 className="font-serif text-2xl font-normal tracking-tight text-black">
        Complete your assessment
      </h3>
      <p className="mx-auto mt-4 max-w-lg font-sans text-sm leading-relaxed text-gray-mid">
        Your purchase is confirmed. The assessment answers personalize your 40-day plan,
        daily actions, and outreach resources. You will not be charged again.
      </p>
      <div className="mt-8 flex justify-center">
        <Button href={ROUTES.creatorDevelopment} variant="primary" size="lg">
          Complete your assessment
        </Button>
      </div>
    </div>
  );
}
