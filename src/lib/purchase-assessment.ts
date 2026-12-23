import { normalizeEmail } from "@/lib/auth/normalize-email";
import {
  getAssessmentById,
  getLatestAssessmentByEmail,
  linkAssessmentToUser,
  updateAssessmentPaymentStatus,
} from "@/lib/assessment-repository";
import type { PurchaseRecord } from "@/lib/purchase-schema";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export async function purchaseHasUsableAssessment(
  purchase: PurchaseRecord
): Promise<boolean> {
  if (!purchase.assessmentId) return false;
  const assessment = await getAssessmentById(purchase.assessmentId);
  return Boolean(assessment);
}

async function assessmentLinkedToOtherPurchase(
  assessmentId: string,
  purchaseId: string
): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("purchases")
    .select("id")
    .eq("assessment_id", assessmentId)
    .neq("id", purchaseId)
    .eq("status", "completed")
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`Failed to check assessment purchase link: ${error.message}`);
  }
  return Boolean(data?.id);
}

export async function attachAssessmentToPurchase(params: {
  purchase: PurchaseRecord;
  assessmentId: string;
  userId?: string | null;
}): Promise<PurchaseRecord> {
  const assessment = await getAssessmentById(params.assessmentId);
  if (!assessment) {
    throw new Error("Assessment not found");
  }

  if (normalizeEmail(assessment.answers.email) !== normalizeEmail(params.purchase.customerEmail)) {
    throw new Error("Assessment email does not match the purchase email");
  }

  if (await assessmentLinkedToOtherPurchase(assessment.assessmentId, params.purchase.id)) {
    throw new Error("Assessment is already linked to another purchase");
  }

  if (params.purchase.assessmentId && params.purchase.assessmentId !== assessment.assessmentId) {
    return params.purchase;
  }

  const supabase = getSupabaseAdmin();
  if (!params.purchase.assessmentId) {
    const { data, error } = await supabase
      .from("purchases")
      .update({
        assessment_id: assessment.assessmentId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.purchase.id)
      .is("assessment_id", null)
      .select("*")
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to attach assessment to purchase: ${error.message}`);
    }
    if (!data) {
      const { getPurchaseByCheckoutSessionId } = await import("@/lib/purchase-repository");
      const refreshed = await getPurchaseByCheckoutSessionId(params.purchase.stripeCheckoutSessionId);
      if (refreshed) return refreshed;
    }
  }

  await updateAssessmentPaymentStatus(assessment.assessmentId, "paid");
  if (params.userId) {
    await linkAssessmentToUser(assessment.assessmentId, params.userId);
  }

  const { getPurchaseByCheckoutSessionId } = await import("@/lib/purchase-repository");
  return (
    (await getPurchaseByCheckoutSessionId(params.purchase.stripeCheckoutSessionId)) ?? {
      ...params.purchase,
      assessmentId: assessment.assessmentId,
    }
  );
}

/**
 * Ensures a paid purchase is linked to an assessment when one already exists
 * for the same customer email, including assessment-before-purchase checkouts
 * that omitted assessment metadata.
 */
export async function resolveAssessmentForPurchase(
  purchase: PurchaseRecord,
  userId?: string | null
): Promise<PurchaseRecord> {
  if (purchase.assessmentId) {
    const assessment = await getAssessmentById(purchase.assessmentId);
    if (assessment) {
      await updateAssessmentPaymentStatus(assessment.assessmentId, "paid");
      if (userId) await linkAssessmentToUser(assessment.assessmentId, userId);
      return purchase;
    }
  }

  const latest = await getLatestAssessmentByEmail(purchase.customerEmail);
  if (!latest) return purchase;

  try {
    return await attachAssessmentToPurchase({
      purchase,
      assessmentId: latest.assessmentId,
      userId,
    });
  } catch (error) {
    console.error("[purchase-assessment] Could not attach existing assessment:", error);
    return purchase;
  }
}
