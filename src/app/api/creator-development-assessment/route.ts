import { apiError, apiSuccess } from "@/lib/api-response";
import { getAssessmentById, saveAssessmentResult } from "@/lib/assessment-repository";
import { getCurrentUser } from "@/lib/auth/require-user";
import { userHasPaidDashboardAccess } from "@/lib/auth/require-paid-access";
import { normalizeEmail } from "@/lib/auth/normalize-email";
import {
  ASSESSMENT_SCHEMA_VERSION,
  assessmentAnswersSchema,
  type AssessmentRecord,
  type AssessmentResult,
} from "@/lib/assessment-schema";
import { ROUTES } from "@/lib/constants";
import { generateAssessmentAnalysis } from "@/lib/openai-assessment";
import { ensurePlanForPurchase } from "@/lib/plan/plan-generator";
import { attachAssessmentToPurchase } from "@/lib/purchase-assessment";
import { getActivePurchaseForUser } from "@/lib/purchase-repository";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = assessmentAnswersSchema.safeParse(body);

    if (!parsed.success) {
      return apiError("Please complete all required assessment fields.", 400);
    }

    const currentUser = await getCurrentUser();
    const paidPurchase =
      currentUser && (await userHasPaidDashboardAccess(currentUser.id))
        ? await getActivePurchaseForUser(currentUser.id)
        : null;

    if (paidPurchase?.assessmentId) {
      const existing = await getAssessmentById(paidPurchase.assessmentId);
      if (existing) {
        const result: AssessmentResult = {
          assessmentId: existing.assessmentId,
          submittedAt: existing.submittedAt,
          schemaVersion: existing.schemaVersion,
          answers: existing.answers,
          source: existing.source,
          analysis: existing.analysis,
        };
        return apiSuccess({
          message: "Assessment already saved for this purchase",
          result,
          paidCustomer: true,
          redirectTo: ROUTES.dashboard,
        });
      }
    }

    const answers = {
      ...parsed.data,
      email: paidPurchase
        ? normalizeEmail(paidPurchase.customerEmail)
        : normalizeEmail(parsed.data.email),
    };

    if (
      paidPurchase &&
      currentUser &&
      normalizeEmail(currentUser.email) !== normalizeEmail(paidPurchase.customerEmail)
    ) {
      return apiError("This account cannot update the assessment for that purchase.", 403);
    }

    const analysis = await generateAssessmentAnalysis(answers);

    const assessmentId = crypto.randomUUID();
    const submittedAt = new Date().toISOString();

    const record: AssessmentRecord = {
      assessmentId,
      submittedAt,
      schemaVersion: ASSESSMENT_SCHEMA_VERSION,
      answers,
      source: "creator-development-assessment",
      analysis,
      paymentStatus: paidPurchase ? "paid" : "free",
    };

    await saveAssessmentResult(record);

    let redirectTo: string | undefined;
    if (paidPurchase && currentUser) {
      const attached = await attachAssessmentToPurchase({
        purchase: paidPurchase,
        assessmentId,
        userId: currentUser.id,
      });
      await ensurePlanForPurchase(currentUser.id, attached);
      redirectTo = ROUTES.dashboard;
    }

    const result: AssessmentResult = {
      assessmentId,
      submittedAt,
      schemaVersion: ASSESSMENT_SCHEMA_VERSION,
      answers,
      source: "creator-development-assessment",
      analysis,
    };

    return apiSuccess({
      message: "Assessment complete",
      result,
      paidCustomer: Boolean(paidPurchase),
      redirectTo,
    });
  } catch (error) {
    console.error("[creator-development-assessment] Error:", error);
    return apiError(
      "We could not generate your assessment. Please try again in a moment.",
      500
    );
  }
}
