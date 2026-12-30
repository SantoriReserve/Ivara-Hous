/**
 * Static onboarding content shared by server and client. Contains NO answer keys;
 * see partner-knowledge-check.ts (server only) for grading.
 */

export type PartnerOnboardingStep = {
  number: number;
  key: string;
  title: string;
};

export const PARTNER_ONBOARDING_STEPS: PartnerOnboardingStep[] = [
  { number: 1, key: "welcome", title: "Welcome" },
  { number: 2, key: "profile", title: "Your profile" },
  { number: 3, key: "country", title: "Country" },
  { number: 4, key: "activities", title: "How you plan to help" },
  { number: 5, key: "offers", title: "What you may introduce" },
  { number: 6, key: "scenarios", title: "Conversations" },
  { number: 7, key: "knowledge", title: "Knowledge check" },
  { number: 8, key: "compensation", title: "Compensation review" },
  { number: 9, key: "agreements", title: "Agreements" },
  { number: 10, key: "payouts", title: "Payout status" },
  { number: 11, key: "enter", title: "Enter your dashboard" },
];

export const PARTNER_ACTIVITY_OPTIONS = [
  {
    value: "share_creator_plan",
    label: "Share the 40-Day Creator Development Plan with creators I know",
  },
  { value: "introduce_travelers", label: "Introduce travelers who want help planning luxury trips" },
  {
    value: "introduce_hospitality",
    label: "Introduce hotels or hospitality brands that may need creator campaigns",
  },
  { value: "educate_community", label: "Write or speak about creator development to my community" },
] as const;

export const PARTNER_CHANNEL_OPTIONS = [
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "youtube", label: "YouTube" },
  { value: "newsletter", label: "Email newsletter" },
  { value: "website", label: "Website or blog" },
  { value: "community", label: "Community or events" },
  { value: "personal_network", label: "Personal network" },
  { value: "other", label: "Other" },
] as const;

export const PARTNER_ACTIVITY_VALUES = PARTNER_ACTIVITY_OPTIONS.map((o) => o.value) as [
  string,
  ...string[],
];
export const PARTNER_CHANNEL_VALUES = PARTNER_CHANNEL_OPTIONS.map((o) => o.value) as [
  string,
  ...string[],
];

export const PARTNER_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "America/Toronto",
  "America/Mexico_City",
  "America/Bogota",
  "America/Sao_Paulo",
  "America/Argentina/Buenos_Aires",
  "Atlantic/Reykjavik",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Lisbon",
  "Europe/Paris",
  "Europe/Madrid",
  "Europe/Berlin",
  "Europe/Rome",
  "Europe/Athens",
  "Africa/Lagos",
  "Africa/Johannesburg",
  "Africa/Nairobi",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Bangkok",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
] as const;

export type PartnerScenario = {
  id: string;
  situation: string;
  say: string;
  avoid: string;
};

export const PARTNER_SCENARIOS: PartnerScenario[] = [
  {
    id: "income",
    situation: "Someone asks how much they could earn if they join as a partner.",
    say: "Partners may earn commissions on eligible, verified customer purchases. Earnings are not guaranteed and depend on real sales, refunds, and program rules.",
    avoid: "Quoting income figures, timelines, or implying that partnering is a reliable source of income.",
  },
  {
    id: "collaborations",
    situation: "A creator asks whether the Creator Development Plan guarantees brand collaborations.",
    say: "The plan is a structured preparation program. Results vary by effort and market fit, and Ivara does not guarantee collaborations, hosted stays, or placements.",
    avoid: "Promising partnerships, free stays, or specific outcomes.",
  },
  {
    id: "travel",
    situation: "A friend wants to book a luxury trip and asks you to arrange it.",
    say: "I can introduce you to Ivara Hous. Share your details through the introduction form and their team will follow up with you directly.",
    avoid: "Booking trips yourself, quoting prices, or sharing supplier access of any kind.",
  },
  {
    id: "recruiting",
    situation: "Someone asks whether they should sign up to be a partner just to earn from others.",
    say: "Registering or inviting others does not create income. Commissions come from eligible customer sales.",
    avoid: "Presenting the program as a recruitment opportunity, a franchise, or employment.",
  },
];

export type PartnerAgreementDefinition = {
  key: "terms" | "privacy" | "marketingRules";
  title: string;
  summary: string[];
};

export const PARTNER_AGREEMENT_DEFINITIONS: PartnerAgreementDefinition[] = [
  {
    key: "terms",
    title: "Partner Terms",
    summary: [
      "You act as an independent introducer; you are not an employee, agent, or franchisee of Ivara Hous.",
      "Commissions apply only to eligible, verified customer purchases and approved projects, and are reversed if a purchase is refunded.",
      "Ivara may change, pause, or end offers and commission schedules, and may restrict an account that breaks the rules.",
    ],
  },
  {
    key: "privacy",
    title: "Privacy Notice",
    summary: [
      "Ivara stores your account details, agreement acceptances, and activity needed to attribute and calculate commissions.",
      "You will see customers only in a limited, masked form. You must not collect or request customer data outside Ivara's forms.",
      "Contact support to request correction or closure of your account.",
    ],
  },
  {
    key: "marketingRules",
    title: "Marketing Rules",
    summary: [
      "Use only approved claims and the required earnings disclosure when you discuss the program.",
      "Never promise income, free luxury stays, creator placements, or guaranteed results.",
      "Do not use spam, misleading urgency, or recruitment-style messaging.",
    ],
  },
];

export const PARTNER_COMMISSION_DISCLOSURE =
  "Ivara Hous partners may earn commissions on eligible customer purchases and approved projects. Earnings are not guaranteed. Registration or inviting others does not create income. Commissions depend on eligible verified sales, refunds, and program rules.";
