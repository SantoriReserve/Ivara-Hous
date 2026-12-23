export type PartnerProgramFaq = {
  id: string;
  category: string;
  question: string;
  answer: string;
};

export const PARTNER_PROGRAM_FAQ_CATEGORIES = [
  "The program",
  "Joining",
  "Introductions",
  "Links and tracking",
  "Compensation",
  "Payouts and leaving",
  "Support",
] as const;

type FaqFacts = {
  priceLabel: string;
  holdDays: number;
  dormancyDays: number;
  minPayoutLabel: string;
  referralWindowDays: number;
  usernameMin: number;
  usernameMax: number;
  travelCommissions: boolean;
  campaignCommissions: boolean;
  payoutsEnabled: boolean;
  enrollmentOpen: boolean;
  showSchedule: boolean;
};

export function buildPartnerProgramFaqs(facts: FaqFacts): PartnerProgramFaq[] {
  const scheduleAnswer =
    "Eligible commission terms are provided before earning activities are activated. Commissions arise from qualifying customer sales. Joining or recruiting alone does not generate a payment, and recruiting is optional. Earnings are not guaranteed.";

  return [
    {
      id: "what-is-it",
      category: "The program",
      question: "What is the Ivara Partner Program?",
      answer:
        "It lets eligible independent partners introduce customers to Ivara’s creator-development products, travel services, and hospitality opportunities. Ivara Hous provides the products and services. Partners may earn commissions on qualifying business under the applicable terms. Participation does not provide equity, employment, travel-agent credentials, guaranteed clients, or guaranteed income.",
    },
    {
      id: "what-would-i-do",
      category: "The program",
      question: "What would I actually do?",
      answer:
        "You would learn the offers, use approved descriptions, and introduce people or organizations who have a real reason to talk with Ivara. That can mean sharing a tracked purchase link for the 40-Day Creator Development Plan, sending a traveler to Ivara’s inquiry form, or submitting a hotel or brand opportunity for Ivara to review. Ivara handles checkout, booking conversations, proposals, contracts, and delivery.",
    },
    {
      id: "joining-free",
      category: "Joining",
      question: "Is joining free?",
      answer:
        "Yes. Membership is free. The current program has no annual fee and does not require a product purchase. That can change only if Ivara publishes a different term. Nothing on this page starts a charge.",
    },
    {
      id: "must-buy",
      category: "Joining",
      question: "Do I need to buy the Creator Development System?",
      answer: `No. Buying the ${facts.priceLabel} 40-Day Creator Development Plan is for customers who want the product. It is not a requirement for partner membership, and buying it does not create a partner account.`,
    },
    {
      id: "following",
      category: "Joining",
      question: "Do I need a large following?",
      answer:
        "No audience size is required. The work is introductions and accurate promotion, which can happen through a personal network, a community, or a public audience. A larger audience is not evidence that someone will earn more.",
    },
    {
      id: "experience",
      category: "Joining",
      question: "Is prior experience required?",
      answer:
        "No prior partner, travel-agent, or hospitality-sales experience is required. You do need to complete onboarding, understand the offers, and use only approved claims.",
    },
    {
      id: "alongside-work",
      category: "Joining",
      question: "Can I participate alongside other work?",
      answer:
        "Yes. Partners are independent. The program is not employment, and it does not ask you to leave other work. You are responsible for your own time, taxes, and any obligations you already have.",
    },
    {
      id: "countries",
      category: "Joining",
      question: "Can I join from my country?",
      answer:
        "We welcome partners across locations. Participation is subject to eligibility and payout availability in your country, confirmed before earning activities are activated.",
    },
    {
      id: "role",
      category: "Joining",
      question: "Am I an employee, business owner, franchisee, or travel agent?",
      answer:
        "You would participate as an independent introducer. You are not an employee, franchisee, or travel agent of Ivara Hous, and joining does not give you booking-system access or travel-agent credentials. You remain responsible for your own business, if you have one.",
    },
    {
      id: "equity",
      category: "Joining",
      question: "Do I receive equity or ownership?",
      answer: "No. The program does not grant equity, shares, or ownership in Ivara Hous.",
    },
    {
      id: "what-can-i-promote",
      category: "Introductions",
      question: "What can I promote?",
      answer:
        "Eligible partners can share the current 40-Day Creator Development Plan, introduce travelers through Ivara’s travel inquiry, and submit hospitality or creator-campaign opportunities. You may use only the approved description of each offer. You may not invent partnerships, testimonials, hotel perks, creator participation, or results.",
    },
    {
      id: "personalized-links",
      category: "Links and tracking",
      question: "How do personalized links work?",
      answer:
        "After onboarding, a partner can choose a username and receive links for the creator-development purchase, travel inquiry, and hospitality opportunity. A visit through an eligible partner’s link can be recorded for that partner. A later purchase can be attributed only when that partner is allowed to share links and the referral is still within the current window.",
    },
    {
      id: "username",
      category: "Links and tracking",
      question: "Can I choose or change my username?",
      answer: `Yes, during onboarding and later in settings. A username is ${facts.usernameMin} to ${facts.usernameMax} characters, using letters, numbers, and single hyphens. It is stored in lowercase. Some names are reserved. You can change it. The previous name stays retired and is not given to someone else. Your partner ID and older referral code do not change, and a change does not move sponsorship or commissions.`,
    },
    {
      id: "tracking",
      category: "Links and tracking",
      question: "How are customer referrals tracked?",
      answer: `Ivara records the visit on its own systems and sets a first-party cookie for about ${facts.referralWindowDays} days, using the window on the current compensation plan. The newest eligible link for that visitor replaces an older active attribution. Inviting someone to consider the partner program is separate and does not attribute a customer purchase.`,
    },
    {
      id: "later-or-another-link",
      category: "Links and tracking",
      question: "What happens if a customer returns later or uses another link?",
      answer: `If the same browser returns within the ${facts.referralWindowDays}-day window, the existing attribution can still apply. If that visitor uses a different eligible partner link, the newer link replaces the earlier one. After the window ends, the old attribution expires.`,
    },
    {
      id: "cross-device",
      category: "Links and tracking",
      question: "Are referrals tracked perfectly across devices?",
      answer:
        "No. Tracking depends on the browser where the link was opened. A later visit from another device, a cleared cookie, or a private browser can miss the earlier introduction. Ivara does not claim perfect cross-device attribution.",
    },
    {
      id: "travel-how",
      category: "Introductions",
      question: "How do travel introductions work?",
      answer: facts.travelCommissions
        ? "A partner shares a travel inquiry link. The traveler submits trip requirements. Ivara’s authorized booking operation handles options, bookings, and service. Travel commissions follow the current published arrangement."
        : "A partner can share a travel inquiry link after participation is confirmed. The traveler submits trip requirements, and Ivara’s booking operation handles options, bookings, and service. Partners do not book trips or quote supplier prices. Eligible commission terms are provided before earning activities are activated.",
    },
    {
      id: "book-hotels",
      category: "Introductions",
      question: "Do I book hotels myself?",
      answer:
        "No. Partners do not book hotels or trips, quote supplier prices, or receive booking-system access by joining. Ivara’s booking operation handles the traveler.",
    },
    {
      id: "hotel-contacts",
      category: "Introductions",
      question: "Do I need existing hotel contacts?",
      answer:
        "No. Existing contacts can be a way to make an introduction, but they are not required. You may also research a suitable prospect and submit the opportunity for Ivara to review.",
    },
    {
      id: "approach-hotels",
      category: "Introductions",
      question: "Can I approach new hotels and brands?",
      answer:
        "You may research prospects and use approved outreach. Ivara confirms whether a proposal should proceed. Do not promise creator participation, perks, prices, or contract terms.",
    },
    {
      id: "contracts",
      category: "Introductions",
      question: "Who negotiates and signs campaign contracts?",
      answer:
        "Ivara Hous approves proposals and contracts and coordinates fulfillment. A partner introduction does not authorize you to negotiate or sign for Ivara.",
    },
    {
      id: "creators",
      category: "Introductions",
      question: "Who chooses and pays creators?",
      answer:
        `Ivara confirms creator availability, chooses the creators for an approved project, and handles creator compensation. Partner compensation, if a project is approved, is based on Ivara’s agency-fee arrangement and excludes creator compensation and other pass-through budgets. ${
          facts.campaignCommissions
            ? "Campaign commissions follow the approved project arrangement."
            : "Eligible commission terms are provided before earning activities are activated."
        }`,
    },
    {
      id: "direct-calculation",
      category: "Compensation",
      question: "How are direct commissions calculated?",
      answer: scheduleAnswer,
    },
    {
      id: "sponsor-active",
      category: "Compensation",
      question: "Can I earn from a partner I introduce?",
      answer: facts.showSchedule
        ? "Sponsor commissions are part of the intended digital-product structure and are not available yet. When a partner you introduce generates a qualifying customer sale, you can earn 5% of that sale. When a partner they introduce generates a qualifying customer sale, you can earn 2%. There is no further paid level. Those amounts come from the customer sale. They are not taken from the other partner’s commission, and enrollment itself generates no commission."
        : "Eligible commission terms are provided before earning activities are activated. No one is paid for joining or for inviting someone.",
    },
    {
      id: "invite-pay",
      category: "Compensation",
      question: "Do I earn money simply by inviting someone?",
      answer:
        "No. Enrollment itself generates no commission, and inviting someone does not either. A sponsor commission can apply only when a partner you introduced later generates a qualifying customer sale.",
    },
    {
      id: "recruiting-required",
      category: "Compensation",
      question: "Is recruiting required?",
      answer:
        "No. Recruiting is optional. A partner can earn direct sales commissions without inviting another partner.",
    },
    {
      id: "guaranteed",
      category: "Compensation",
      question: "Are earnings or opportunities guaranteed?",
      answer:
        "No. Introductions require outreach and customer or client demand. Nothing on this page is a forecast, and greater effort does not necessarily produce earnings. The Creator Development Plan is not a guaranteed route to paid campaigns, collaborations, or hosted stays.",
    },
    {
      id: "perks",
      category: "Compensation",
      question: "Are travel perks or complimentary stays included?",
      answer:
        "No. The program does not include free travel, complimentary stays, or hotel perks. Do not promise those to anyone.",
    },
    {
      id: "payable",
      category: "Payouts and leaving",
      question: "When does a commission become payable?",
      answer: `A recorded digital commission stays pending for about ${facts.holdDays} days so a refund can be applied. After that hold, and if the sale is not refunded or disputed, it can be approved as payable. Payable means the amount is ready to be paid. It is not a payment. ${
        facts.payoutsEnabled
          ? "Payouts are sent only after identity and payout details are verified."
          : "A recorded commission is not a payment. Payouts are sent only after eligibility and payout details are confirmed."
      }`,
    },
    {
      id: "refund",
      category: "Payouts and leaving",
      question: "What happens after a refund, cancellation, or dispute?",
      answer:
        "A refund or cancellation of the related purchase reverses the connected commission. A dispute holds the commission until it is resolved. Nothing is paid while a commission is reversed, held, or disputed.",
    },
    {
      id: "payout-details",
      category: "Payouts and leaving",
      question: "How do payout verification, countries, currencies, and thresholds work?",
      answer: facts.payoutsEnabled
        ? "Payouts are sent only after participation, country eligibility, and payout details are confirmed. Participation is subject to eligibility and payout availability in your country, confirmed before earning activities are activated."
        : "A recorded commission is not a payment. Payouts are sent only after participation, country eligibility, and payout details are confirmed. Participation is subject to eligibility and payout availability in your country, confirmed before earning activities are activated.",
    },
    {
      id: "inactive",
      category: "Payouts and leaving",
      question: "What if my account is inactive?",
      answer: `The program can mark an account dormant after ${facts.dormancyDays} days without meaningful activity. Signing in by itself does not count as that activity. Dormancy does not delete commissions already recorded. Meaningful activity can return the account to its earlier working status. Restricted or closed accounts cannot continue selling.`,
    },
    {
      id: "leave",
      category: "Payouts and leaving",
      question: "Can I leave the program?",
      answer:
        "There is no self-serve button to close an account. Contact Ivara through the partner support request, or the public contact form if you cannot sign in, and ask for the account to be closed. Ivara can also restrict an account that breaks the rules.",
    },
    {
      id: "leave-commissions",
      category: "Payouts and leaving",
      question: "What happens to previously earned commissions if I leave?",
      answer:
        `Recorded commissions stay subject to the same refund, hold, dispute, and payout rules. Closing an account does not turn a pending amount into a payment, and it does not delete the record. ${
          facts.payoutsEnabled
            ? "Payment still requires verified payout details."
            : "Payment still requires confirmed eligibility and payout details."
        }`,
    },
    {
      id: "support",
      category: "Support",
      question: "How do I get support?",
      answer:
        "Signed-in partners can send a support request from the partner account. Someone at Ivara Hous reviews it. If you cannot sign in, use the contact form on this website. There is no separate partner community forum.",
    },
    {
      id: "enrollment-open",
      category: "Support",
      question: "Is enrollment currently open?",
      answer: facts.enrollmentOpen
        ? "You can join from this page. Creating an account does not activate commission earning. Participation and payout eligibility must be confirmed before earning activities begin."
        : "Enrollment is not open for self-service registration right now. Existing partners can sign in.",
    },
  ];
}
