/**
 * Knowledge check content with answer key. Import from server code only: the client receives
 * questions without `correctOptionId` and sees explanations only after submitting.
 */

export type KnowledgeCheckQuestion = {
  id: string;
  prompt: string;
  options: { id: string; label: string }[];
  correctOptionId: string;
  explanation: string;
};

export type PublicKnowledgeCheckQuestion = Omit<
  KnowledgeCheckQuestion,
  "correctOptionId" | "explanation"
>;

export const KNOWLEDGE_CHECK_QUESTIONS: KnowledgeCheckQuestion[] = [
  {
    id: "earnings-claim",
    prompt: "Which statement about earnings is acceptable to share with others?",
    options: [
      { id: "a", label: "Partners can expect a steady monthly income." },
      {
        id: "b",
        label:
          "Partners may earn commissions on eligible verified sales; earnings are not guaranteed.",
      },
      { id: "c", label: "Most partners earn back their time quickly." },
    ],
    correctOptionId: "b",
    explanation:
      "Only the required disclosure is permitted. Income expectations, timelines, and comparisons are not allowed.",
  },
  {
    id: "recruiting",
    prompt: "Does registering or inviting other partners create income by itself?",
    options: [
      { id: "a", label: "No. Commissions come from eligible customer sales." },
      { id: "b", label: "Yes, a one-time sign-up amount is paid for each person." },
      { id: "c", label: "Yes, but only above a minimum number of invitations." },
    ],
    correctOptionId: "a",
    explanation:
      "Inviting or registering people never creates income. Network figures are counts only.",
  },
  {
    id: "collaborations",
    prompt:
      "A customer asks whether the Creator Development Plan guarantees brand collaborations. What is accurate?",
    options: [
      { id: "a", label: "Yes, completing the plan leads to collaborations." },
      {
        id: "b",
        label: "Results vary by effort and market fit; nothing is guaranteed.",
      },
      { id: "c", label: "Yes, but only for creators above a follower count." },
    ],
    correctOptionId: "b",
    explanation:
      "Never promise collaborations, hosted stays, or placements. Use only approved claims.",
  },
  {
    id: "travel",
    prompt: "A traveler wants help planning a luxury trip. What is your role?",
    options: [
      { id: "a", label: "Book the trip and send them a quote." },
      { id: "b", label: "Share supplier access so they can compare options." },
      {
        id: "c",
        label: "Introduce them through Ivara's intake form; Ivara handles all coordination.",
      },
    ],
    correctOptionId: "c",
    explanation:
      "Partners do not book trips, quote prices, or share supplier credentials. Ivara coordinates under its own arrangements.",
  },
  {
    id: "refunds",
    prompt: "A customer you introduced receives a refund. What happens to the related commission?",
    options: [
      { id: "a", label: "It is reversed." },
      { id: "b", label: "It is kept, because the sale already happened." },
      { id: "c", label: "It moves to a different product." },
    ],
    correctOptionId: "a",
    explanation: "Refunds reverse related commissions, including any sponsor shares.",
  },
  {
    id: "self-purchase",
    prompt: "Can you earn a commission on your own purchase?",
    options: [
      { id: "a", label: "Yes, using your own link." },
      { id: "b", label: "No. Self-purchases are excluded." },
      { id: "c", label: "Only if a friend completes the checkout for you." },
    ],
    correctOptionId: "b",
    explanation:
      "Self-purchases, and attempts to route them through others, are excluded and may lead to account restrictions.",
  },
  {
    id: "payouts",
    prompt: "Are live bank payouts currently available?",
    options: [
      { id: "a", label: "Yes, as soon as a commission is approved." },
      {
        id: "b",
        label:
          "Not yet. Live payouts stay disabled until founder approval and an accepted payment provider.",
      },
      { id: "c", label: "Yes, but only on the first of each month." },
    ],
    correctOptionId: "b",
    explanation:
      "Commission statuses can be tracked, but real payouts remain disabled during private testing.",
  },
];

export function toPublicQuestions(): PublicKnowledgeCheckQuestion[] {
  return KNOWLEDGE_CHECK_QUESTIONS.map(({ id, prompt, options }) => ({ id, prompt, options }));
}

export type KnowledgeCheckResult = {
  questionId: string;
  correct: boolean;
  explanation: string;
};

export function gradeKnowledgeCheck(answers: Record<string, string>): {
  passed: boolean;
  correctCount: number;
  total: number;
  results: KnowledgeCheckResult[];
} {
  const results = KNOWLEDGE_CHECK_QUESTIONS.map((question) => ({
    questionId: question.id,
    correct: answers[question.id] === question.correctOptionId,
    explanation: question.explanation,
  }));
  const correctCount = results.filter((result) => result.correct).length;

  return {
    passed: correctCount === KNOWLEDGE_CHECK_QUESTIONS.length,
    correctCount,
    total: KNOWLEDGE_CHECK_QUESTIONS.length,
    results,
  };
}
