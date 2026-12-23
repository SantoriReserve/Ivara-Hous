import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ROUTES } from "@/lib/constants";
import { validatePartnerProgramApplication } from "@/lib/partner/partner-program-application";
import {
  getPartnerProgramCta,
  getPublishedPartnerProgramCta,
  isLocalCompensationPreview,
  sanitizePartnerInvitationCode,
  shouldShowProposedCommissionSchedule,
} from "@/lib/partner/partner-program";
import { buildPartnerProgramFaqs } from "@/lib/partner/partner-program-content";

describe("partner program public page", () => {
  it("publishes Join when enrollment is open and login when closed", () => {
    const closed = getPartnerProgramCta({ enrollmentOpen: false });
    assert.equal(closed.primaryLabel, "Partner Login");
    assert.equal(closed.registerHref, null);
    const open = getPartnerProgramCta({ enrollmentOpen: true });
    assert.equal(open.primaryLabel, "Join Ivara Partners");
    assert.equal(open.primaryHref, ROUTES.partnersRegister);
    assert.equal(open.secondaryHref, ROUTES.partnersLogin);
    assert.equal(typeof getPublishedPartnerProgramCta().primaryLabel, "string");
  });

  it("keeps enrollment closed and does not link to registration", () => {
    const cta = getPartnerProgramCta({ enrollmentOpen: false, invitationCode: "INVITE-1234" });
    assert.equal(cta.status, "Enrollment is not open yet.");
    assert.equal(cta.primaryHref, ROUTES.partnersLogin);
    assert.equal(cta.registerHref, null);
    assert.equal(cta.primaryHref.includes(ROUTES.partnersRegister), false);
  });

  it("preserves a valid sponsor invitation only when enrollment is open", () => {
    assert.equal(sanitizePartnerInvitationCode(" invite-1234 "), "INVITE-1234");
    assert.equal(sanitizePartnerInvitationCode("bad code"), null);
    const cta = getPartnerProgramCta({ enrollmentOpen: true, invitationCode: "invite-1234" });
    assert.equal(cta.registerHref, `${ROUTES.partnersRegister}?code=INVITE-1234`);
    assert.equal(cta.primaryHref, cta.registerHref);
    assert.equal(cta.secondaryHref, ROUTES.partnersLogin);
  });

  it("requires consent and a real location before an application can be stored", () => {
    const now = 1_000_000;
    const base = {
      fullName: "Bella Stone",
      email: "bella@example.com",
      countryCode: "FJ",
      channels: ["instagram"],
      activities: ["introduce_travelers"],
      privacyConsent: true,
      marketingOptIn: false,
      companyWebsite: "",
      startedAt: now - 5000,
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
      sponsorReference: "",
    };
    assert.equal(validatePartnerProgramApplication(base, now), null);
    assert.match(validatePartnerProgramApplication({ ...base, privacyConsent: false }, now) ?? "", /Consent/);
    assert.match(validatePartnerProgramApplication({ ...base, countryCode: "XX" }, now) ?? "", /country/);
    assert.match(validatePartnerProgramApplication({ ...base, companyWebsite: "https://spam.test" }, now) ?? "", /could not accept/);
  });

  it("shows the proposed schedule only in local development unless publication is explicit", () => {
    assert.equal(isLocalCompensationPreview({ vercelEnv: "", nodeEnv: "development" }), true);
    assert.equal(isLocalCompensationPreview({ vercelEnv: "production", nodeEnv: "production" }), false);
    assert.equal(isLocalCompensationPreview({ vercelEnv: "preview", nodeEnv: "production" }), false);
    assert.equal(isLocalCompensationPreview({ vercelEnv: "", nodeEnv: "production" }), false);
    assert.equal(
      shouldShowProposedCommissionSchedule({
        publicPageEnabled: false,
        schedulePublic: false,
        localPreview: true,
      }),
      true
    );
    assert.equal(
      shouldShowProposedCommissionSchedule({
        publicPageEnabled: false,
        schedulePublic: false,
        localPreview: false,
      }),
      false
    );
    assert.equal(
      shouldShowProposedCommissionSchedule({
        publicPageEnabled: true,
        schedulePublic: false,
        localPreview: true,
      }),
      false
    );
    assert.equal(
      shouldShowProposedCommissionSchedule({
        publicPageEnabled: true,
        schedulePublic: true,
        localPreview: false,
      }),
      true
    );
  });

  it("states free membership and join wording while registration is automatic", () => {
    const faqs = buildPartnerProgramFaqs({
      priceLabel: "$150",
      holdDays: 30,
      dormancyDays: 90,
      minPayoutLabel: "$50.00",
      referralWindowDays: 30,
      usernameMin: 3,
      usernameMax: 24,
      travelCommissions: false,
      campaignCommissions: false,
      payoutsEnabled: false,
      enrollmentOpen: true,
      showSchedule: false,
    });
    const joiningFree = faqs.find((item) => item.id === "joining-free");
    const countries = faqs.find((item) => item.id === "countries");
    assert.equal(joiningFree?.answer.startsWith("Yes. Membership is free."), true);
    assert.equal(joiningFree?.answer.includes("planned to be free"), false);
    assert.equal(countries?.question, "Can I join from my country?");
    assert.equal(countries?.answer.includes("applications"), false);
  });
});
