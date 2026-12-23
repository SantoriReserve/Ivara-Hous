import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "fs";
import { requireIsolatedPartnerDatabase } from "./partner-isolated-env.mts";

async function main() {
  requireIsolatedPartnerDatabase();
  const session = JSON.parse(readFileSync(".partner-e2e-session.local", "utf8"));
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const { createInvitation, createPartnerFromInvitation, updateOnboardingState } = await import(
    "../src/lib/partner/partner-repository"
  );

  const tag = `${session.tag}-onb`;
  const email = `partner-e2e-onboarding-${tag}@ivarahous.test`;
  const password = session.password as string;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: "[SYNTHETIC] Onboarding Review", synthetic: true },
  });
  if (error || !data.user) throw error ?? new Error("no user");
  session.userIds.push(data.user.id);
  const inv = await createInvitation({ note: `e2e-${tag}`, email });
  let partner = await createPartnerFromInvitation({
    userId: data.user.id,
    email,
    fullName: "[SYNTHETIC] Onboarding Review",
    invitationCode: inv.code,
    isTestAccount: true,
  });
  partner = await updateOnboardingState(partner.id, 2, {
    countryCode: "US",
    synthetic: true,
    label: "mid-onboarding UI review",
  });
  session.onboardingReview = { email, partnerId: partner.id, step: partner.onboardingStep };
  writeFileSync(".partner-e2e-session.local", JSON.stringify(session, null, 2), { mode: 0o600 });
  console.log("onboarding_review_ready step=", partner.onboardingStep);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
