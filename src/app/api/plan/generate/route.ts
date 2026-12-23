import { NextResponse } from "next/server";
import { userHasPaidDashboardAccess } from "@/lib/auth/require-paid-access";
import { getCurrentUser } from "@/lib/auth/require-user";
import { ensurePlanForPurchase, retryFailedPlan } from "@/lib/plan/plan-generator";
import { purchaseHasUsableAssessment, resolveAssessmentForPurchase } from "@/lib/purchase-assessment";
import { getActivePurchaseForUser } from "@/lib/purchase-repository";

export const maxDuration = 300;

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const hasAccess = await userHasPaidDashboardAccess(user.id);
  if (!hasAccess) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const purchase = await getActivePurchaseForUser(user.id);
  if (!purchase) {
    return NextResponse.json({ error: "No active purchase" }, { status: 404 });
  }

  const resolvedPurchase = await resolveAssessmentForPurchase(purchase, user.id);
  if (!(await purchaseHasUsableAssessment(resolvedPurchase))) {
    return NextResponse.json({ status: "no_assessment", canRetry: false });
  }

  let retry = false;
  try {
    const body = (await request.json()) as { retry?: boolean };
    retry = Boolean(body.retry);
  } catch {
    retry = false;
  }

  const result = retry
    ? await retryFailedPlan(user.id, resolvedPurchase)
    : await ensurePlanForPurchase(user.id, resolvedPurchase);

  return NextResponse.json({
    ...result,
    canRetry: result.status === "failed" || result.status === "error",
  });
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const purchase = await getActivePurchaseForUser(user.id);
  if (!purchase) {
    return NextResponse.json({ error: "No active purchase" }, { status: 404 });
  }

  const resolvedPurchase = await resolveAssessmentForPurchase(purchase, user.id);
  const hasAssessment = await purchaseHasUsableAssessment(resolvedPurchase);
  const { getPlanByPurchaseId } = await import("@/lib/plan/plan-repository");
  const plan = await getPlanByPurchaseId(resolvedPurchase.id);

  return NextResponse.json({
    hasAssessment,
    canRetry: Boolean(hasAssessment && plan?.status === "failed"),
    plan: plan
      ? {
          id: plan.id,
          status: plan.status,
          completionPercentage: plan.completionPercentage,
          currentFocusDay: plan.currentFocusDay,
        }
      : null,
  });
}
