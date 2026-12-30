import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AssessmentForm } from "@/components/assessment/AssessmentForm";
import { PageHero } from "@/components/layout/PageHero";
import { getCurrentUser } from "@/lib/auth/require-user";
import { userHasPaidDashboardAccess } from "@/lib/auth/require-paid-access";
import { getProfileByUserId } from "@/lib/auth/profile-repository";
import { ROUTES } from "@/lib/constants";
import { getDashboardPlanReadiness } from "@/lib/dashboard/plan-readiness";

export const metadata: Metadata = {
  title: "Creator Development System",
  description:
    "Take the Ivara Hous Creator Development assessment and receive a complimentary preview of your personalized creator evaluation.",
};

export default async function CreatorDevelopmentPage() {
  const user = await getCurrentUser();
  const paidCustomer = user ? await userHasPaidDashboardAccess(user.id) : false;
  const profile = user ? await getProfileByUserId(user.id) : null;
  const readiness = paidCustomer ? await getDashboardPlanReadiness() : null;
  if (paidCustomer && readiness?.hasAssessment) {
    redirect(ROUTES.dashboard);
  }

  return (
    <>
      <PageHero
        label="Creator Development"
        title="Creator Development Assessment"
        description={
          paidCustomer
            ? "Your purchase is confirmed. Complete this assessment so we can personalize your 40-day plan. Your answers are saved as you go, and you will not be charged again."
            : "A strategic assessment for aspiring travel creators — evaluate your positioning, portfolio strength, and partnership potential, then receive a complimentary preview of your personalized evaluation."
        }
      />
      <section className="overflow-x-hidden py-section sm:py-section-md lg:py-section-xl">
        <div className="luxury-container max-w-2xl px-6 sm:px-10">
          <AssessmentForm
            paidCustomer={paidCustomer}
            defaultEmail={user?.email ?? ""}
            defaultFullName={profile?.fullName ?? ""}
          />
        </div>
      </section>
    </>
  );
}
