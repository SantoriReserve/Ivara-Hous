import { evaluatePartnerEligibility } from "@/lib/partner/partner-eligibility";
import { getPartnerById, setPayoutEligible, setSalesEligible } from "@/lib/partner/partner-repository";
import type { PartnerRecord } from "@/lib/partner/partner-types";

/**
 * Onboarding completion can unlock partner tools. It does not enable live earning.
 * Live earning and payout eligibility stay closed until the global financial gates are met.
 */
export async function applyAutomaticPartnerEligibility(
  partner: PartnerRecord,
  options: { emailConfirmed: boolean }
): Promise<PartnerRecord> {
  const evaluation = evaluatePartnerEligibility(partner, options);
  let current = partner;

  if (evaluation.onboarding.eligible && !current.salesEligible) {
    current = await setSalesEligible(current.id, true);
  }

  if (evaluation.payout.eligible && !current.payoutEligible) {
    current = await setPayoutEligible(current.id, true);
  }

  return (await getPartnerById(current.id)) ?? current;
}
