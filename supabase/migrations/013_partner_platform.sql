-- Partner Platform: private distribution layer (invitations, attribution, ledger)
-- Public enrollment and live payouts are application-gated; this schema supports both.

-- ---------------------------------------------------------------------------
-- Feature / audit helpers
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  actor_email TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_audit_events_created_at_idx
  ON partner_audit_events (created_at DESC);
CREATE INDEX IF NOT EXISTS partner_audit_events_entity_idx
  ON partner_audit_events (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- Compensation plans (versioned)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_compensation_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'retired')),
  currency TEXT NOT NULL DEFAULT 'usd',
  -- basis points of collected product amount after discounts, excluding tax
  direct_bps INTEGER NOT NULL DEFAULT 3000 CHECK (direct_bps >= 0 AND direct_bps <= 10000),
  sponsor_l1_bps INTEGER NOT NULL DEFAULT 500 CHECK (sponsor_l1_bps >= 0 AND sponsor_l1_bps <= 10000),
  sponsor_l2_bps INTEGER NOT NULL DEFAULT 200 CHECK (sponsor_l2_bps >= 0 AND sponsor_l2_bps <= 10000),
  max_allocation_bps INTEGER NOT NULL DEFAULT 3700,
  exclude_self_purchases BOOLEAN NOT NULL DEFAULT true,
  referral_window_days INTEGER NOT NULL DEFAULT 30,
  notes TEXT,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  effective_to TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (direct_bps + sponsor_l1_bps + sponsor_l2_bps <= max_allocation_bps)
);

CREATE UNIQUE INDEX IF NOT EXISTS partner_compensation_plans_one_active
  ON partner_compensation_plans (status)
  WHERE status = 'active';

INSERT INTO partner_compensation_plans (
  slug, name, version, status, direct_bps, sponsor_l1_bps, sponsor_l2_bps, max_allocation_bps, notes
)
VALUES (
  'digital-cds-v1',
  'Creator Development Plan — Proposed 30/5/2',
  1,
  'active',
  3000,
  500,
  200,
  3700,
  'Proposed schedule pending founder legal/payment-provider approval. Live payouts remain disabled by app config.'
)
ON CONFLICT (slug) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Offers catalog
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('digital_product', 'travel_introduction', 'hospitality_campaign')),
  title TEXT NOT NULL,
  short_description TEXT NOT NULL,
  deliverables TEXT NOT NULL DEFAULT '',
  price_label TEXT NOT NULL,
  price_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'usd',
  approved_claims TEXT NOT NULL DEFAULT '',
  restrictions TEXT NOT NULL DEFAULT '',
  refund_notes TEXT NOT NULL DEFAULT '',
  resources_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  compensation_plan_id UUID REFERENCES partner_compensation_plans (id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  commissions_enabled BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO partner_offers (
  slug, kind, title, short_description, deliverables, price_label, price_cents,
  approved_claims, restrictions, refund_notes, commissions_enabled, sort_order
)
VALUES
(
  '40-day-creator-development-plan',
  'digital_product',
  '40-Day Creator Development Plan',
  'Digital program helping creators prepare for luxury hospitality partnerships.',
  'Assessment-informed 40-day plan, dashboard tasks, content guidance, and partnership preparation resources.',
  '$150 USD',
  15000,
  'Helps creators build a clearer partnership-ready foundation. Results vary by effort and market fit.',
  'Partners must use approved claims only. No guaranteed collaborations, income, or free stays.',
  'Refunds follow existing Creator Development Plan purchase terms. Refunds reverse related commissions.',
  true,
  10
),
(
  'luxury-travel-introduction',
  'travel_introduction',
  'Luxury Travel Introduction',
  'Introduce travelers for Ivara Hous coordination under authorized booking arrangements.',
  'Traveler intake, staff follow-up, quote/confirmation workflow handled by Ivara.',
  'Custom / trip-dependent',
  NULL,
  'Ivara Hous coordinates luxury travel through authorized booking arrangements.',
  'Partners do not book trips, share supplier credentials, or act as travel agents for Ivara.',
  'Travel partner commissions stay disabled until founder confirms the applicable arrangement.',
  false,
  20
),
(
  'hospitality-campaign-development',
  'hospitality_campaign',
  'Hospitality & Creator Campaign Development',
  'Originate qualified hotel/brand opportunities for Ivara hospitality and creator services.',
  'Prospect registration, qualification, proposal support, and delivery handoff to Ivara operations.',
  'Project-based agency fee',
  NULL,
  'Partners may introduce opportunities; Ivara controls proposals, contracts, creator approvals, and fulfillment.',
  'No guaranteed creator participation, results, hosted stays, or pricing authority.',
  'Campaign commissions require an approved project budget and schedule before activation.',
  false,
  30
)
ON CONFLICT (slug) DO NOTHING;

UPDATE partner_offers o
SET compensation_plan_id = p.id
FROM partner_compensation_plans p
WHERE o.slug = '40-day-creator-development-plan'
  AND p.slug = 'digital-cds-v1'
  AND o.compensation_plan_id IS NULL;

-- ---------------------------------------------------------------------------
-- Invitations (founder-issued only while public enrollment is off)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  email TEXT,
  invited_by_user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  sponsor_partner_id UUID,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  note TEXT,
  expires_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  accepted_by_user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_invitations_code_idx ON partner_invitations (code);
CREATE INDEX IF NOT EXISTS partner_invitations_email_idx ON partner_invitations (email);

-- ---------------------------------------------------------------------------
-- Partners
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users (id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  preferred_language TEXT NOT NULL DEFAULT 'en',
  timezone TEXT NOT NULL DEFAULT 'America/New_York',
  country_code TEXT,
  marketing_channels TEXT[] NOT NULL DEFAULT '{}',
  intended_activities TEXT[] NOT NULL DEFAULT '{}',
  referral_code TEXT NOT NULL UNIQUE,
  sponsor_partner_id UUID REFERENCES partners (id) ON DELETE SET NULL,
  invitation_id UUID REFERENCES partner_invitations (id) ON DELETE SET NULL,
  -- Separate fields so one state never implies all three
  account_status TEXT NOT NULL DEFAULT 'registered'
    CHECK (account_status IN (
      'registered', 'onboarding', 'qualified', 'payout_ready', 'dormant', 'restricted', 'closed'
    )),
  sales_eligible BOOLEAN NOT NULL DEFAULT false,
  payout_eligible BOOLEAN NOT NULL DEFAULT false,
  onboarding_step INTEGER NOT NULL DEFAULT 0,
  onboarding_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  knowledge_check_passed_at TIMESTAMPTZ,
  terms_version_accepted TEXT,
  terms_accepted_at TIMESTAMPTZ,
  privacy_version_accepted TEXT,
  privacy_accepted_at TIMESTAMPTZ,
  marketing_rules_version_accepted TEXT,
  marketing_rules_accepted_at TIMESTAMPTZ,
  last_meaningful_activity_at TIMESTAMPTZ,
  dormant_at TIMESTAMPTZ,
  restricted_reason TEXT,
  payout_provider TEXT,
  payout_provider_account_ref TEXT,
  payout_verification_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (payout_verification_status IN (
      'not_started', 'pending', 'verified', 'failed', 'unsupported'
    )),
  is_test_account BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partners_email_idx ON partners (email);
CREATE INDEX IF NOT EXISTS partners_sponsor_idx ON partners (sponsor_partner_id);
CREATE INDEX IF NOT EXISTS partners_status_idx ON partners (account_status);
CREATE INDEX IF NOT EXISTS partners_referral_code_idx ON partners (referral_code);

ALTER TABLE partner_invitations
  DROP CONSTRAINT IF EXISTS partner_invitations_sponsor_partner_id_fkey;

ALTER TABLE partner_invitations
  ADD CONSTRAINT partner_invitations_sponsor_partner_id_fkey
  FOREIGN KEY (sponsor_partner_id) REFERENCES partners (id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Partner links
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  offer_id UUID REFERENCES partner_offers (id) ON DELETE SET NULL,
  link_type TEXT NOT NULL CHECK (link_type IN (
    'product_purchase', 'travel_inquiry', 'business_opportunity', 'partner_invitation'
  )),
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  destination_path TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  click_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_links_partner_idx ON partner_links (partner_id);

-- ---------------------------------------------------------------------------
-- Attribution (customer side) — separate from partner sponsorship
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_referral_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  link_id UUID REFERENCES partner_links (id) ON DELETE SET NULL,
  offer_slug TEXT,
  visitor_key TEXT,
  landing_path TEXT,
  utm JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_referral_events_partner_idx
  ON partner_referral_events (partner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS partner_attributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  link_id UUID REFERENCES partner_links (id) ON DELETE SET NULL,
  offer_slug TEXT,
  customer_email TEXT,
  customer_user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  visitor_key TEXT,
  source TEXT NOT NULL DEFAULT 'referral_link',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired', 'superseded', 'invalidated')),
  attributed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  purchase_id UUID REFERENCES purchases (id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_attributions_partner_idx ON partner_attributions (partner_id);
CREATE INDEX IF NOT EXISTS partner_attributions_email_idx ON partner_attributions (customer_email);
CREATE INDEX IF NOT EXISTS partner_attributions_purchase_idx ON partner_attributions (purchase_id);

ALTER TABLE purchases
  ADD COLUMN IF NOT EXISTS partner_attribution_id UUID REFERENCES partner_attributions (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS attributed_partner_id UUID REFERENCES partners (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS purchases_attributed_partner_idx ON purchases (attributed_partner_id);

-- ---------------------------------------------------------------------------
-- Financial ledger (integer minor units)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_ledger_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID REFERENCES partners (id) ON DELETE CASCADE,
  account_code TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  name TEXT NOT NULL,
  UNIQUE (partner_id, account_code, currency)
);

CREATE TABLE IF NOT EXISTS partner_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_group_id UUID NOT NULL,
  account_id UUID NOT NULL REFERENCES partner_ledger_accounts (id) ON DELETE RESTRICT,
  partner_id UUID REFERENCES partners (id) ON DELETE SET NULL,
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'usd',
  entry_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted'
    CHECK (status IN ('pending', 'posted', 'void')),
  purchase_id UUID REFERENCES purchases (id) ON DELETE SET NULL,
  compensation_plan_id UUID REFERENCES partner_compensation_plans (id) ON DELETE SET NULL,
  compensation_plan_version INTEGER,
  related_entry_id UUID REFERENCES partner_ledger_entries (id) ON DELETE SET NULL,
  idempotency_key TEXT UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_ledger_entries_partner_idx
  ON partner_ledger_entries (partner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS partner_ledger_entries_group_idx
  ON partner_ledger_entries (entry_group_id);
CREATE INDEX IF NOT EXISTS partner_ledger_entries_purchase_idx
  ON partner_ledger_entries (purchase_id);

CREATE TABLE IF NOT EXISTS partner_commission_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES purchases (id) ON DELETE CASCADE,
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('direct', 'sponsor_l1', 'sponsor_l2')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'usd',
  bps INTEGER NOT NULL,
  base_amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending', 'approved', 'payable', 'payout_initiated', 'paid',
      'held', 'reversed', 'disputed'
    )),
  compensation_plan_id UUID REFERENCES partner_compensation_plans (id) ON DELETE SET NULL,
  compensation_plan_version INTEGER,
  ledger_entry_group_id UUID,
  hold_reason TEXT,
  approved_at TIMESTAMPTZ,
  payable_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  reversed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (purchase_id, partner_id, role)
);

CREATE INDEX IF NOT EXISTS partner_commission_allocations_partner_idx
  ON partner_commission_allocations (partner_id, status);

CREATE TABLE IF NOT EXISTS partner_payout_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'queued', 'processing', 'paid', 'failed', 'cancelled')),
  provider TEXT NOT NULL DEFAULT 'none',
  total_cents INTEGER NOT NULL DEFAULT 0,
  scheduled_for TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  failure_reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS partner_payout_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES partner_payout_batches (id) ON DELETE CASCADE,
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'initiated', 'paid', 'failed', 'cancelled')),
  provider_ref TEXT,
  failure_reason TEXT,
  allocation_ids UUID[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Travel introductions
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_travel_introductions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  link_id UUID REFERENCES partner_links (id) ON DELETE SET NULL,
  traveler_name TEXT NOT NULL,
  traveler_email TEXT NOT NULL,
  traveler_phone TEXT,
  destination TEXT,
  travel_dates TEXT,
  flexibility TEXT,
  party_size TEXT,
  budget_range TEXT,
  preferences TEXT,
  follow_up_permission BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN (
      'submitted', 'contacted', 'quoted', 'confirmed', 'travelled',
      'cancelled', 'commission_received', 'closed'
    )),
  supplier_reference TEXT,
  booking_reference TEXT,
  received_commission_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'usd',
  staff_notes TEXT,
  status_timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_travel_introductions_partner_idx
  ON partner_travel_introductions (partner_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Hospitality / campaign opportunities
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  link_id UUID REFERENCES partner_links (id) ON DELETE SET NULL,
  company_name TEXT NOT NULL,
  property_name TEXT,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT,
  contact_source TEXT,
  needs TEXT,
  budget_range TEXT,
  dates TEXT,
  deliverables TEXT,
  creator_suggestions TEXT,
  ownership_expires_at TIMESTAMPTZ,
  duplicate_of_id UUID REFERENCES partner_opportunities (id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'registered'
    CHECK (status IN (
      'registered', 'duplicate_review', 'outreach', 'interested', 'qualified',
      'proposal_internal', 'proposal_sent', 'agreement_signed', 'client_paid',
      'creator_confirmed', 'in_delivery', 'completed', 'commission_settled',
      'closed_lost'
    )),
  agency_fee_cents INTEGER,
  partner_commission_cents INTEGER,
  creator_fees_cents INTEGER,
  production_costs_cents INTEGER,
  ad_spend_cents INTEGER,
  pass_through_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'usd',
  conversation_log JSONB NOT NULL DEFAULT '[]'::jsonb,
  status_timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
  staff_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_opportunities_partner_idx
  ON partner_opportunities (partner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS partner_opportunities_company_idx
  ON partner_opportunities (lower(company_name));

-- ---------------------------------------------------------------------------
-- Resources, community, support
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS partner_resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body_markdown TEXT NOT NULL DEFAULT '',
  asset_url TEXT,
  version TEXT NOT NULL DEFAULT '1.0',
  is_active BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO partner_resources (slug, title, category, summary, body_markdown, version)
VALUES
(
  'commission-disclosure-v1',
  'Required Commission Disclosure',
  'compliance',
  'Plain-language disclosure partners must use when discussing earnings.',
  'Ivara Hous partners may earn commissions on eligible customer purchases and approved projects. Earnings are not guaranteed. Registration or inviting others does not create income. Commissions depend on eligible verified sales, refunds, and program rules.',
  '1.0'
),
(
  'marketing-rules-v1',
  'Partner Marketing Rules',
  'compliance',
  'Approved claims and prohibited recruitment-style marketing.',
  'Use only approved product claims. Do not promise income, free luxury stays, creator placements, or guaranteed results. Do not present the program as employment, franchise ownership, or a get-rich opportunity.',
  '1.0'
),
(
  'cds-offer-brief',
  'Creator Development Plan — Offer Brief',
  'offers',
  'How to explain the 40-Day Creator Development Plan.',
  'Position the plan as a structured development system for creators preparing for luxury hospitality partnerships. Emphasize clarity, process, and preparation—not guaranteed collaborations.',
  '1.0'
)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS partner_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'partners'
    CHECK (audience IN ('partners', 'staff', 'all')),
  published_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS partner_support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('general', 'commission_dispute', 'payout', 'attribution', 'compliance', 'technical')),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'pending', 'resolved', 'closed')),
  staff_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS partner_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium'
    CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_review', 'resolved', 'dismissed')),
  partner_id UUID REFERENCES partners (id) ON DELETE SET NULL,
  related_entity_type TEXT,
  related_entity_id TEXT,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS partner_agreement_acceptances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  agreement_type TEXT NOT NULL,
  version TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip_hash TEXT,
  user_agent TEXT,
  UNIQUE (partner_id, agreement_type, version)
);

-- ---------------------------------------------------------------------------
-- RLS: partners can read own rows; service role bypasses for app writes
-- ---------------------------------------------------------------------------

ALTER TABLE partner_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_compensation_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_referral_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_commission_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_payout_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_payout_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_travel_introductions ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_agreement_acceptances ENABLE ROW LEVEL SECURITY;

-- Idempotent policies (safe to re-run). Partners read own rows; service role bypasses RLS.
DROP POLICY IF EXISTS partners_select_own ON partners;
CREATE POLICY partners_select_own ON partners
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS partner_links_select_own ON partner_links;
CREATE POLICY partner_links_select_own ON partner_links
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS partner_attributions_select_own ON partner_attributions;
CREATE POLICY partner_attributions_select_own ON partner_attributions
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS partner_commission_allocations_select_own ON partner_commission_allocations;
CREATE POLICY partner_commission_allocations_select_own ON partner_commission_allocations
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS partner_ledger_entries_select_own ON partner_ledger_entries;
CREATE POLICY partner_ledger_entries_select_own ON partner_ledger_entries
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS partner_travel_select_own ON partner_travel_introductions;
CREATE POLICY partner_travel_select_own ON partner_travel_introductions
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS partner_opportunities_select_own ON partner_opportunities;
CREATE POLICY partner_opportunities_select_own ON partner_opportunities
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS partner_support_select_own ON partner_support_tickets;
CREATE POLICY partner_support_select_own ON partner_support_tickets
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS partner_agreements_select_own ON partner_agreement_acceptances;
CREATE POLICY partner_agreements_select_own ON partner_agreement_acceptances
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS partner_offers_select_active ON partner_offers;
CREATE POLICY partner_offers_select_active ON partner_offers
  FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS partner_resources_select_active ON partner_resources;
CREATE POLICY partner_resources_select_active ON partner_resources
  FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS partner_announcements_select_published ON partner_announcements;
CREATE POLICY partner_announcements_select_published ON partner_announcements
  FOR SELECT USING (published_at IS NOT NULL AND audience IN ('partners', 'all'));

DROP POLICY IF EXISTS partner_compensation_plans_select_active ON partner_compensation_plans;
CREATE POLICY partner_compensation_plans_select_active ON partner_compensation_plans
  FOR SELECT USING (status IN ('active', 'retired'));

-- Existing customer purchases RLS is unchanged (purchases_select_own).
-- New purchase columns are nullable FKs and do not alter customer select policies.
