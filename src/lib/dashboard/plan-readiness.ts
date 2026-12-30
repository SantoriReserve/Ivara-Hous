import { getCurrentUser } from "@/lib/auth/require-user";
import { getActivePlanForUser } from "@/lib/plan/plan-repository";
import {
  purchaseHasUsableAssessment,
  resolveAssessmentForPurchase,
} from "@/lib/purchase-assessment";
import { getActivePurchaseForUser } from "@/lib/purchase-repository";

export async function getDashboardPlanReadiness() {
  const user = await getCurrentUser();
  if (!user) {
    return { user: null, purchase: null, plan: null, hasAssessment: false };
  }

  const purchase = await getActivePurchaseForUser(user.id);
  const resolved = purchase ? await resolveAssessmentForPurchase(purchase, user.id) : null;
  const hasAssessment = resolved ? await purchaseHasUsableAssessment(resolved) : false;
  const plan = await getActivePlanForUser(user.id);

  return { user, purchase: resolved, plan, hasAssessment };
}
