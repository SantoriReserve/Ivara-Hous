import type { AssessmentAnswers } from "@/lib/assessment";
import {
  ASSESSMENT_SCHEMA_VERSION,
  deriveCollaborationTimeline,
  type AssessmentAnalysis,
} from "@/lib/assessment-schema";

function scoreFromText(value: string, base: number): number {
  const lengthBoost = Math.min(25, Math.floor(value.trim().length / 12));
  return Math.max(35, Math.min(88, base + lengthBoost));
}

/**
 * Deterministic analysis used when OpenAI is unavailable.
 * Isolated/local environments can still complete the assessment and generate a plan.
 */
export function buildFallbackAssessmentAnalysis(
  answers: AssessmentAnswers
): AssessmentAnalysis {
  const scores = {
    creatorReadiness: scoreFromText(answers.travelExperience + answers.goals, 52),
    portfolioStrength: scoreFromText(answers.portfolioLink + answers.contentStyle, 48),
    contentQuality: scoreFromText(answers.contentStyle + answers.niche, 50),
    partnershipPotential: scoreFromText(answers.dreamPartnerships + answers.desiredOutcome, 54),
    luxuryTravelAlignment: scoreFromText(answers.niche + answers.travelExperience, 56),
  };
  const timeline = deriveCollaborationTimeline(scores);
  const stage =
    scores.creatorReadiness >= 70
      ? "Emerging travel creator"
      : "Developing travel creator";
  const archetype = answers.niche.toLowerCase().includes("luxury")
    ? "Luxury travel storyteller"
    : "Travel creator";
  const tier = scores.partnershipPotential >= 70 ? "Boutique hospitality" : "Emerging hospitality";

  return {
    schemaVersion: ASSESSMENT_SCHEMA_VERSION,
    scores,
    scoreExplanations: {
      creatorReadiness: `Your stated experience and goals currently place you at ${stage.toLowerCase()}.`,
      portfolioStrength: "Your portfolio notes show where a tighter set of hospitality-ready samples will help.",
      contentQuality: `Your ${answers.contentStyle} style is the base for a more consistent publishing system.`,
      partnershipPotential: "Your dream partnerships and desired outcome give a clear outreach direction.",
      luxuryTravelAlignment: `Your niche, ${answers.niche}, can be positioned more specifically for hospitality partners.`,
    },
    preview: {
      currentCreatorStage: stage,
      creatorArchetype: archetype,
      idealPartnershipTier: tier,
      topStrengths: [
        `Clear niche focus around ${answers.niche}`,
        "A stated partnership goal that can guide outreach",
        "Enough travel context to start a 40-day action plan",
      ],
      growthOpportunities: [
        "Build a tighter hospitality portfolio sequence",
        "Turn goals into weekly outreach actions",
        "Make the content style more consistent across platforms",
      ],
      estimatedTimelineToFirstCollaboration: timeline,
      recommendedNextStep:
        "Use these answers to generate your personalized 40-day plan and begin Day 1.",
      priorityFocusAreas: [
        "Portfolio proof for hospitality partners",
        "Weekly outreach rhythm",
        "Consistent travel content system",
      ],
    },
    developmentFoundation: {
      creatorStage: stage,
      creatorArchetype: archetype,
      idealPartnershipTier: tier,
      priorityFocusAreas: [
        "Portfolio proof for hospitality partners",
        "Weekly outreach rhythm",
        "Consistent travel content system",
      ],
      portfolioDevelopmentPriority: "Create a short set of stay, dining, and destination samples.",
      outreachReadiness: scores.partnershipPotential >= 70 ? "high" : "moderate",
      contentConsistencyLevel: scores.contentQuality >= 70 ? "high" : "moderate",
      hospitalityExperienceLevel: scores.luxuryTravelAlignment >= 70 ? "high" : "moderate",
      estimatedCollaborationTimeline: timeline,
    },
    foundation: {
      creatorProfileSummary: `${answers.fullName} is a ${answers.niche} creator based in ${answers.location}.`,
      positioningStatement: `${answers.fullName} helps hospitality brands through ${answers.contentStyle} travel storytelling.`,
      nicheAlignment: `${answers.niche} aligns with hotel, dining, and destination partnership outreach.`,
      audienceProfile: `An audience interested in ${answers.niche} travel and creator-led recommendations.`,
      contentPillars: [
        "Destination storytelling",
        "Hospitality experiences",
        "Creator process and proof",
      ],
      portfolioGaps: [
        "A concise hospitality case-study sequence",
        "Clear before-and-after partnership examples",
      ],
      planGenerationSeed: {
        primaryGoal: answers.desiredOutcome || answers.goals,
        secondaryGoals: [answers.goals, answers.dreamPartnerships].filter(Boolean).slice(0, 2),
        constraints: [
          answers.biggestChallenge,
          answers.budgetResources || "Time and production resources need a weekly cadence",
        ],
        recommendedPlanFocus: [
          "Portfolio samples",
          "Outreach execution",
          "Content consistency",
        ],
        suggestedMilestones: [
          { milestone: "Publish a hospitality-ready portfolio set", targetWindow: "Days 1-14" },
          { milestone: "Send the first partnership pitches", targetWindow: "Days 15-28" },
          { milestone: "Review replies and refine the offer", targetWindow: "Days 29-40" },
        ],
      },
      developmentPriorities: [
        {
          area: "Portfolio",
          priority: "high",
          rationale: "Hospitality partners need visible proof before a collaboration.",
        },
        {
          area: "Outreach",
          priority: "high",
          rationale: answers.biggestChallenge,
        },
        {
          area: "Content system",
          priority: "medium",
          rationale: "A repeatable publishing rhythm supports both portfolio and pitches.",
        },
      ],
    },
    extensions: {
      contentStrategy: null,
      portfolioDevelopmentPlan: null,
      hotelOutreachRecommendations: null,
      fortyDayPlan: null,
      dailyActionPlan: null,
      contentCalendar: null,
      dashboardProgress: null,
    },
  };
}
