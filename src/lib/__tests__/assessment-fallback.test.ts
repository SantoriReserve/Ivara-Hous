import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFallbackAssessmentAnalysis } from "../assessment-fallback";
import { assessmentAnalysisSchema } from "../assessment-schema";

describe("fallback assessment analysis", () => {
  it("returns schema-valid analysis from assessment answers", () => {
    const analysis = buildFallbackAssessmentAnalysis({
      fullName: "Ivara Test Customer",
      email: "info@ivarahous.com",
      location: "Punta Cana, Dominican Republic",
      instagram: "",
      tiktok: "",
      niche: "Luxury travel",
      followerCount: "5k-25k",
      portfolioLink: "",
      travelExperience: "Hosted stays and destination storytelling.",
      contentStyle: "Editorial and cinematic",
      goals: "Book paid hotel collaborations.",
      dreamPartnerships: "Boutique hotels in the Caribbean.",
      biggestChallenge: "Turning interest into confirmed partnerships.",
      upcomingTravel: "",
      budgetResources: "",
      equipment: "",
      desiredOutcome: "A repeatable outreach system and first paid stay.",
    });

    const parsed = assessmentAnalysisSchema.safeParse(analysis);
    assert.equal(parsed.success, true);
    assert.equal(analysis.preview.topStrengths.length, 3);
    assert.equal(analysis.foundation.planGenerationSeed.suggestedMilestones.length >= 2, true);
  });
});
