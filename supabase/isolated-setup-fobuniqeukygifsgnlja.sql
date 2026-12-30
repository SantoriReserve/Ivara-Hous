-- Isolated Supabase setup for project fobuniqeukygifsgnlja ONLY.
-- Do NOT run this file on production project plwxhpfanbfoomqswhir.
-- Fresh-database ordered schema from migrations 001 through 018.
-- Creates tables, indexes, RLS, policies, triggers, and catalog seed rows.
-- Does not copy production customers, users, purchases, or secrets.
-- Safe to re-run on the isolated project: IF NOT EXISTS / DROP POLICY IF EXISTS / ON CONFLICT DO NOTHING.

CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- ===========================================================================
-- BEGIN 001_phase2_assessments_purchases.sql
-- ===========================================================================

-- Phase 2: assessments + purchases (no auth tables yet)

CREATE TABLE IF NOT EXISTS assessments (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  source TEXT NOT NULL,
  answers JSONB NOT NULL,
  analysis JSONB NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'free' CHECK (payment_status IN ('free', 'paid')),
  submitted_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assessments_email_idx ON assessments (email);

CREATE TABLE IF NOT EXISTS purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID REFERENCES assessments (id) ON DELETE SET NULL,
  customer_email TEXT NOT NULL,
  stripe_customer_id TEXT,
  stripe_checkout_session_id TEXT NOT NULL UNIQUE,
  stripe_payment_intent_id TEXT,
  product_slug TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL CHECK (status IN ('completed', 'refunded')),
  purchased_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS purchases_customer_email_idx ON purchases (customer_email);
CREATE INDEX IF NOT EXISTS purchases_assessment_id_idx ON purchases (assessment_id);

-- END 001_phase2_assessments_purchases.sql

-- ===========================================================================
-- BEGIN 002_phase3a_auth_profiles.sql
-- ===========================================================================

-- Phase 3A: Supabase Auth, profiles, purchase claiming (no plan tables yet)

ALTER TABLE assessments
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

ALTER TABLE purchases
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS assessments_user_id_idx ON assessments (user_id);
CREATE INDEX IF NOT EXISTS purchases_user_id_idx ON purchases (user_id);

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  onboarding_completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS profiles_email_idx ON profiles (email);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_select_own ON profiles;
CREATE POLICY profiles_select_own ON profiles
  FOR SELECT
  USING (auth.uid() = id);

DROP POLICY IF EXISTS profiles_update_own ON profiles;
CREATE POLICY profiles_update_own ON profiles
  FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS assessments_select_own ON assessments;
CREATE POLICY assessments_select_own ON assessments
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS purchases_select_own ON purchases;
CREATE POLICY purchases_select_own ON purchases
  FOR SELECT
  USING (auth.uid() = user_id);

-- END 002_phase3a_auth_profiles.sql

-- ===========================================================================
-- BEGIN 003_phase3b_plan_core.sql
-- ===========================================================================

-- Phase 3B.1: Plan core tables, completion trigger, RLS

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS congratulations_seen_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS plan_instances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  purchase_id UUID NOT NULL UNIQUE REFERENCES purchases (id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL REFERENCES assessments (id) ON DELETE RESTRICT,
  product_slug TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'generating'
    CHECK (status IN ('generating', 'active', 'completed', 'failed')),
  plan_version TEXT NOT NULL,
  generator_version TEXT NOT NULL,
  assessment_schema_version TEXT NOT NULL,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  current_focus_day INTEGER NOT NULL DEFAULT 1 CHECK (current_focus_day BETWEEN 1 AND 40),
  total_required_tasks INTEGER NOT NULL DEFAULT 0,
  completed_required_tasks INTEGER NOT NULL DEFAULT 0,
  completion_percentage NUMERIC(5, 2) NOT NULL DEFAULT 0
    CHECK (completion_percentage >= 0 AND completion_percentage <= 100),
  completed_at TIMESTAMPTZ,
  plan_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS plan_instances_user_id_idx ON plan_instances (user_id);
CREATE INDEX IF NOT EXISTS plan_instances_assessment_id_idx ON plan_instances (assessment_id);
CREATE INDEX IF NOT EXISTS plan_instances_status_idx ON plan_instances (status);

CREATE TABLE IF NOT EXISTS plan_weeks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_instance_id UUID NOT NULL REFERENCES plan_instances (id) ON DELETE CASCADE,
  week_number INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 6),
  title TEXT NOT NULL,
  milestone TEXT NOT NULL,
  success_criteria TEXT NOT NULL,
  start_day INTEGER NOT NULL CHECK (start_day BETWEEN 1 AND 40),
  end_day INTEGER NOT NULL CHECK (end_day BETWEEN 1 AND 40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_instance_id, week_number)
);

CREATE INDEX IF NOT EXISTS plan_weeks_plan_instance_id_idx ON plan_weeks (plan_instance_id);

CREATE TABLE IF NOT EXISTS plan_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_instance_id UUID NOT NULL REFERENCES plan_instances (id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 40),
  week_number INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 6),
  title TEXT NOT NULL,
  objective TEXT NOT NULL,
  focus_area TEXT NOT NULL,
  estimated_minutes INTEGER NOT NULL DEFAULT 45 CHECK (estimated_minutes > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_instance_id, day_number)
);

CREATE INDEX IF NOT EXISTS plan_days_plan_instance_id_idx ON plan_days (plan_instance_id);

CREATE TABLE IF NOT EXISTS plan_day_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_instance_id UUID NOT NULL REFERENCES plan_instances (id) ON DELETE CASCADE,
  plan_day_id UUID NOT NULL REFERENCES plan_days (id) ON DELETE CASCADE,
  task_order INTEGER NOT NULL CHECK (task_order >= 1),
  task_type TEXT NOT NULL
    CHECK (task_type IN ('action', 'research', 'create', 'review', 'reflect')),
  title TEXT NOT NULL,
  instruction TEXT NOT NULL,
  deliverable TEXT NOT NULL,
  success_criteria TEXT NOT NULL,
  is_required BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_day_id, task_order)
);

CREATE INDEX IF NOT EXISTS plan_day_tasks_plan_instance_id_idx ON plan_day_tasks (plan_instance_id);
CREATE INDEX IF NOT EXISTS plan_day_tasks_plan_day_id_idx ON plan_day_tasks (plan_day_id);

CREATE TABLE IF NOT EXISTS plan_task_completions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_instance_id UUID NOT NULL REFERENCES plan_instances (id) ON DELETE CASCADE,
  plan_day_task_id UUID NOT NULL REFERENCES plan_day_tasks (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('not_started', 'completed', 'skipped')),
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_day_task_id, user_id)
);

CREATE INDEX IF NOT EXISTS plan_task_completions_plan_instance_id_idx
  ON plan_task_completions (plan_instance_id);
CREATE INDEX IF NOT EXISTS plan_task_completions_user_id_idx ON plan_task_completions (user_id);

CREATE OR REPLACE FUNCTION public.recompute_plan_completion(p_plan_instance_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total INTEGER;
  v_completed INTEGER;
  v_percentage NUMERIC(5, 2);
  v_current_status TEXT;
BEGIN
  SELECT COUNT(*)
  INTO v_total
  FROM plan_day_tasks
  WHERE plan_instance_id = p_plan_instance_id
    AND is_required = true;

  SELECT COUNT(*)
  INTO v_completed
  FROM plan_task_completions c
  INNER JOIN plan_day_tasks t ON t.id = c.plan_day_task_id
  WHERE c.plan_instance_id = p_plan_instance_id
    AND c.status = 'completed'
    AND t.is_required = true;

  IF v_total = 0 THEN
    v_percentage := 0;
  ELSE
    v_percentage := ROUND((v_completed::NUMERIC / v_total::NUMERIC) * 100, 2);
  END IF;

  SELECT status INTO v_current_status
  FROM plan_instances
  WHERE id = p_plan_instance_id;

  UPDATE plan_instances
  SET
    total_required_tasks = v_total,
    completed_required_tasks = v_completed,
    completion_percentage = v_percentage,
    status = CASE
      WHEN v_percentage = 100 THEN 'completed'
      WHEN v_current_status = 'completed' AND v_percentage < 100 THEN 'active'
      ELSE status
    END,
    completed_at = CASE
      WHEN v_percentage = 100 THEN COALESCE(completed_at, now())
      ELSE NULL
    END,
    updated_at = now()
  WHERE id = p_plan_instance_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trigger_recompute_plan_completion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recompute_plan_completion(OLD.plan_instance_id);
    RETURN OLD;
  END IF;

  PERFORM public.recompute_plan_completion(NEW.plan_instance_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS plan_task_completions_recompute ON plan_task_completions;

CREATE TRIGGER plan_task_completions_recompute
  AFTER INSERT OR UPDATE OR DELETE ON plan_task_completions
  FOR EACH ROW
  EXECUTE FUNCTION public.trigger_recompute_plan_completion();

ALTER TABLE plan_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_day_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_task_completions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plan_instances_select_own ON plan_instances;
CREATE POLICY plan_instances_select_own ON plan_instances
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS plan_weeks_select_own ON plan_weeks;
CREATE POLICY plan_weeks_select_own ON plan_weeks
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM plan_instances pi
      WHERE pi.id = plan_weeks.plan_instance_id
        AND pi.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS plan_days_select_own ON plan_days;
CREATE POLICY plan_days_select_own ON plan_days
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM plan_instances pi
      WHERE pi.id = plan_days.plan_instance_id
        AND pi.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS plan_day_tasks_select_own ON plan_day_tasks;
CREATE POLICY plan_day_tasks_select_own ON plan_day_tasks
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM plan_instances pi
      WHERE pi.id = plan_day_tasks.plan_instance_id
        AND pi.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS plan_task_completions_select_own ON plan_task_completions;
CREATE POLICY plan_task_completions_select_own ON plan_task_completions
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS plan_task_completions_insert_own ON plan_task_completions;
CREATE POLICY plan_task_completions_insert_own ON plan_task_completions
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM plan_instances pi
      WHERE pi.id = plan_task_completions.plan_instance_id
        AND pi.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS plan_task_completions_update_own ON plan_task_completions;
CREATE POLICY plan_task_completions_update_own ON plan_task_completions
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS plan_task_completions_delete_own ON plan_task_completions;
CREATE POLICY plan_task_completions_delete_own ON plan_task_completions
  FOR DELETE
  USING (auth.uid() = user_id);

-- END 003_phase3b_plan_core.sql

-- ===========================================================================
-- BEGIN 004_email_deliveries.sql
-- ===========================================================================

-- Email delivery tracking + future PDF attachment support

CREATE TABLE IF NOT EXISTS email_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  purchase_id UUID REFERENCES purchases (id) ON DELETE SET NULL,
  plan_instance_id UUID REFERENCES plan_instances (id) ON DELETE SET NULL,
  email_type TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  resend_id TEXT,
  attachment_url TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS email_deliveries_user_id_idx ON email_deliveries (user_id);
CREATE INDEX IF NOT EXISTS email_deliveries_purchase_id_idx ON email_deliveries (purchase_id);
CREATE INDEX IF NOT EXISTS email_deliveries_email_type_idx ON email_deliveries (email_type);

-- END 004_email_deliveries.sql

-- ===========================================================================
-- BEGIN 005_dashboard_engagement.sql
-- ===========================================================================

-- Dashboard engagement: content tracking + learning insights

CREATE TABLE IF NOT EXISTS content_idea_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  idea_id TEXT NOT NULL,
  planned BOOLEAN NOT NULL DEFAULT false,
  filmed BOOLEAN NOT NULL DEFAULT false,
  edited BOOLEAN NOT NULL DEFAULT false,
  posted BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, idea_id)
);

CREATE INDEX IF NOT EXISTS content_idea_progress_user_id_idx ON content_idea_progress (user_id);

CREATE TABLE IF NOT EXISTS learning_insight_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  insight_id TEXT NOT NULL,
  day_number INTEGER,
  prompt TEXT NOT NULL,
  response TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, insight_id, day_number)
);

CREATE INDEX IF NOT EXISTS learning_insight_responses_user_id_idx ON learning_insight_responses (user_id);

ALTER TABLE content_idea_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_insight_responses ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY content_idea_progress_select_own ON content_idea_progress
    FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY content_idea_progress_insert_own ON content_idea_progress
    FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY content_idea_progress_update_own ON content_idea_progress
    FOR UPDATE USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY learning_insight_responses_select_own ON learning_insight_responses
    FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY learning_insight_responses_insert_own ON learning_insight_responses
    FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY learning_insight_responses_update_own ON learning_insight_responses
    FOR UPDATE USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- END 005_dashboard_engagement.sql

-- ===========================================================================
-- BEGIN 006_content_daily_pins.sql
-- ===========================================================================

-- Daily content assignment pins (Today ↔ Content Library integration)

CREATE TABLE IF NOT EXISTS content_daily_pins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL,
  idea_id TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, day_number)
);

CREATE INDEX IF NOT EXISTS content_daily_pins_user_id_idx ON content_daily_pins (user_id);

ALTER TABLE content_daily_pins ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY content_daily_pins_select_own ON content_daily_pins
    FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY content_daily_pins_insert_own ON content_daily_pins
    FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY content_daily_pins_update_own ON content_daily_pins
    FOR UPDATE USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- END 006_content_daily_pins.sql

-- ===========================================================================
-- BEGIN 007_email_deliveries_analytics.sql
-- ===========================================================================

-- Email delivery analytics indexes for future admin dashboard

CREATE INDEX IF NOT EXISTS email_deliveries_created_at_idx
  ON email_deliveries (created_at DESC);

CREATE INDEX IF NOT EXISTS email_deliveries_status_idx
  ON email_deliveries (status);

CREATE INDEX IF NOT EXISTS email_deliveries_recipient_email_idx
  ON email_deliveries (recipient_email);

-- END 007_email_deliveries_analytics.sql

-- ===========================================================================
-- BEGIN 008_form_submissions_crm.sql
-- ===========================================================================

-- CRM form submissions for admin dashboard (Make/Notion flows unchanged)

CREATE TABLE IF NOT EXISTS creator_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  location TEXT,
  instagram TEXT,
  niche TEXT,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewing', 'approved', 'declined', 'follow_up')),
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'creator-application',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS creator_applications_email_idx ON creator_applications (email);
CREATE INDEX IF NOT EXISTS creator_applications_status_idx ON creator_applications (status);
CREATE INDEX IF NOT EXISTS creator_applications_submitted_at_idx ON creator_applications (submitted_at DESC);

CREATE TABLE IF NOT EXISTS partner_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  email TEXT NOT NULL,
  website TEXT,
  location TEXT,
  inquiry_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'in_conversation', 'partnered', 'not_fit')),
  notes TEXT,
  source TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_inquiries_email_idx ON partner_inquiries (email);
CREATE INDEX IF NOT EXISTS partner_inquiries_status_idx ON partner_inquiries (status);
CREATE INDEX IF NOT EXISTS partner_inquiries_submitted_at_idx ON partner_inquiries (submitted_at DESC);

CREATE TABLE IF NOT EXISTS contact_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  inquiry_type TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'replied', 'archived')),
  notes TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_inquiries_email_idx ON contact_inquiries (email);
CREATE INDEX IF NOT EXISTS contact_inquiries_status_idx ON contact_inquiries (status);
CREATE INDEX IF NOT EXISTS contact_inquiries_submitted_at_idx ON contact_inquiries (submitted_at DESC);

-- END 008_form_submissions_crm.sql

-- ===========================================================================
-- BEGIN 009_partnership_places_cache.sql
-- ===========================================================================

-- Partnership discovery cache: city geocodes, POI properties, location search results

CREATE TABLE IF NOT EXISTS partnership_city_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_hash TEXT NOT NULL UNIQUE,
  city_key TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  geoapify_place_id TEXT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '90 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partnership_city_cache_expires_idx
  ON partnership_city_cache (expires_at);

CREATE TABLE IF NOT EXISTS partnership_places (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'geoapify',
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  geoapify_categories TEXT[] NOT NULL DEFAULT '{}',
  address TEXT NOT NULL DEFAULT '',
  city_key TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  website TEXT,
  phone TEXT,
  image_url TEXT,
  image_source TEXT,
  raw_data JSONB,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source, external_id)
);

CREATE INDEX IF NOT EXISTS partnership_places_city_country_idx
  ON partnership_places (city_key, country);

CREATE INDEX IF NOT EXISTS partnership_places_expires_idx
  ON partnership_places (expires_at);

CREATE TABLE IF NOT EXISTS partnership_location_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_hash TEXT NOT NULL UNIQUE,
  city_key TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  location_label TEXT NOT NULL DEFAULT '',
  place_ids UUID[] NOT NULL DEFAULT '{}',
  result_count INTEGER NOT NULL DEFAULT 0,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partnership_location_cache_expires_idx
  ON partnership_location_cache (expires_at);

CREATE TABLE IF NOT EXISTS partnership_search_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  location_label TEXT NOT NULL DEFAULT '',
  city_key TEXT NOT NULL DEFAULT '',
  result_count INTEGER NOT NULL DEFAULT 0,
  cache_hit BOOLEAN NOT NULL DEFAULT false,
  source TEXT NOT NULL DEFAULT 'mixed',
  credits_used INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partnership_search_logs_user_idx
  ON partnership_search_logs (user_id, created_at DESC);

ALTER TABLE partnership_city_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE partnership_places ENABLE ROW LEVEL SECURITY;
ALTER TABLE partnership_location_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE partnership_search_logs ENABLE ROW LEVEL SECURITY;

-- Service role writes all cache tables; authenticated users read cached places only.

DO $$ BEGIN
  CREATE POLICY partnership_places_select_authenticated ON partnership_places
    FOR SELECT TO authenticated USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY partnership_search_logs_select_own ON partnership_search_logs
    FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY partnership_search_logs_insert_own ON partnership_search_logs
    FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- END 009_partnership_places_cache.sql

-- ===========================================================================
-- BEGIN 010_partnership_contact_intelligence.sql
-- ===========================================================================

-- Partnership contact intelligence cache fields

ALTER TABLE partnership_places
  ADD COLUMN IF NOT EXISTS instagram TEXT,
  ADD COLUMN IF NOT EXISTS contact_intelligence JSONB;

CREATE INDEX IF NOT EXISTS partnership_places_contact_intel_idx
  ON partnership_places ((contact_intelligence IS NOT NULL));

-- END 010_partnership_contact_intelligence.sql

-- ===========================================================================
-- BEGIN 011_auth_onboarding_hardening.sql
-- ===========================================================================

-- Harden customer data isolation for auth/purchase onboarding.

-- email_deliveries is service-role only (no anon/authenticated policies).
ALTER TABLE email_deliveries ENABLE ROW LEVEL SECURITY;

-- Faster email lookups for onboarding / resend / webhook idempotency.
CREATE INDEX IF NOT EXISTS email_deliveries_purchase_type_status_idx
  ON email_deliveries (purchase_id, email_type, status)
  WHERE purchase_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS email_deliveries_recipient_type_created_idx
  ON email_deliveries (recipient_email, email_type, created_at DESC);

-- END 011_auth_onboarding_hardening.sql

-- ===========================================================================
-- BEGIN 012_admin_customer_crm.sql
-- ===========================================================================

-- Admin CRM: private customer notes + tags (service-role only via app)

CREATE TABLE IF NOT EXISTS admin_customer_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_key TEXT NOT NULL,
  user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  purchase_id UUID REFERENCES purchases (id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_customer_notes_customer_key_idx
  ON admin_customer_notes (customer_key, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_customer_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_key TEXT NOT NULL,
  user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  purchase_id UUID REFERENCES purchases (id) ON DELETE SET NULL,
  tag TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_key, tag)
);

CREATE INDEX IF NOT EXISTS admin_customer_tags_tag_idx
  ON admin_customer_tags (tag);

CREATE INDEX IF NOT EXISTS admin_customer_tags_customer_key_idx
  ON admin_customer_tags (customer_key);

ALTER TABLE admin_customer_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_customer_tags ENABLE ROW LEVEL SECURITY;

-- END 012_admin_customer_crm.sql

-- ===========================================================================
-- BEGIN 013_partner_platform.sql
-- ===========================================================================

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

-- END 013_partner_platform.sql

-- ===========================================================================
-- BEGIN 014_partner_usernames.sql
-- ===========================================================================

-- Partner usernames are public handles. The partner UUID and referral code stay immutable.
-- Retired usernames remain reserved so old links cannot be reassigned.

ALTER TABLE partners
  ADD COLUMN IF NOT EXISTS username TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS partners_username_lower_idx
  ON partners (lower(username))
  WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS partner_username_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partners (id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  retired_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS partner_username_history_lower_idx
  ON partner_username_history (lower(username));

CREATE OR REPLACE FUNCTION prevent_retired_username_reassignment()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.username IS NOT NULL AND EXISTS (
    SELECT 1
    FROM partner_username_history AS history
    WHERE lower(history.username) = lower(NEW.username)
      AND history.partner_id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'username_retired' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS partners_prevent_retired_username ON partners;
CREATE TRIGGER partners_prevent_retired_username
  BEFORE INSERT OR UPDATE OF username ON partners
  FOR EACH ROW
  EXECUTE FUNCTION prevent_retired_username_reassignment();

ALTER TABLE partner_username_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS partner_username_history_select_own ON partner_username_history;
CREATE POLICY partner_username_history_select_own ON partner_username_history
  FOR SELECT USING (
    partner_id IN (SELECT id FROM partners WHERE user_id = auth.uid())
  );

-- END 014_partner_usernames.sql

-- ===========================================================================
-- BEGIN 015_partner_program_applications.sql
-- ===========================================================================

-- Partner Program applications. A saved application is not earning eligibility,
-- a partner account, or a customer-sale attribution.

CREATE TABLE IF NOT EXISTS partner_program_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  country_code TEXT NOT NULL,
  country_name TEXT NOT NULL,
  channels TEXT[] NOT NULL,
  activities TEXT[] NOT NULL,
  privacy_accepted_at TIMESTAMPTZ NOT NULL,
  marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  marketing_consent_at TIMESTAMPTZ,
  sponsor_reference TEXT,
  sponsor_kind TEXT CHECK (sponsor_kind IS NULL OR sponsor_kind IN ('username', 'invitation')),
  sponsor_partner_id UUID,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewing', 'accepted', 'declined')),
  internal_notes TEXT NOT NULL DEFAULT '',
  ip_hash TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  viewed_at TIMESTAMPTZ,
  staff_notification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (staff_notification_status IN ('pending', 'sending', 'sent', 'failed')),
  staff_notification_attempts INTEGER NOT NULL DEFAULT 0,
  staff_notification_sent_at TIMESTAMPTZ,
  staff_notification_error TEXT,
  staff_notification_provider_id TEXT,
  applicant_receipt_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (applicant_receipt_status IN ('pending', 'sending', 'sent', 'failed')),
  applicant_receipt_attempts INTEGER NOT NULL DEFAULT 0,
  applicant_receipt_sent_at TIMESTAMPTZ,
  applicant_receipt_error TEXT,
  applicant_receipt_provider_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS partner_program_applications_email_key
  ON partner_program_applications (lower(email));

CREATE INDEX IF NOT EXISTS partner_program_applications_submitted_at_idx
  ON partner_program_applications (submitted_at DESC);

CREATE INDEX IF NOT EXISTS partner_program_applications_status_idx
  ON partner_program_applications (status, submitted_at DESC);

CREATE INDEX IF NOT EXISTS partner_program_applications_ip_hash_idx
  ON partner_program_applications (ip_hash, submitted_at DESC);

CREATE TABLE IF NOT EXISTS partner_program_application_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES partner_program_applications (id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_program_application_events_application_idx
  ON partner_program_application_events (application_id, created_at DESC);

ALTER TABLE partner_program_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_program_application_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE partner_program_applications FROM PUBLIC;
REVOKE ALL ON TABLE partner_program_applications FROM anon;
REVOKE ALL ON TABLE partner_program_applications FROM authenticated;
REVOKE ALL ON TABLE partner_program_application_events FROM PUBLIC;
REVOKE ALL ON TABLE partner_program_application_events FROM anon;
REVOKE ALL ON TABLE partner_program_application_events FROM authenticated;

-- END 015_partner_program_applications.sql

-- ===========================================================================
-- BEGIN 016_partner_program_application_workflow.sql
-- ===========================================================================

-- Upgrades an earlier application table that only stored a received/closed status.
-- Safe to run after the current 015 migration as well.

ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS reference TEXT;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS marketing_consent_at TIMESTAMPTZ;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS sponsor_reference TEXT;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS sponsor_kind TEXT;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS sponsor_partner_id UUID;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS internal_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS viewed_at TIMESTAMPTZ;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS staff_notification_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS staff_notification_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS staff_notification_sent_at TIMESTAMPTZ;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS staff_notification_error TEXT;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS staff_notification_provider_id TEXT;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS applicant_receipt_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS applicant_receipt_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS applicant_receipt_sent_at TIMESTAMPTZ;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS applicant_receipt_error TEXT;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS applicant_receipt_provider_id TEXT;
ALTER TABLE partner_program_applications ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE partner_program_applications
SET reference = 'IPA-' || upper(substr(replace(id::text, '-', ''), 1, 8))
WHERE reference IS NULL;

UPDATE partner_program_applications
SET idempotency_key = 'legacy-' || id::text
WHERE idempotency_key IS NULL;

UPDATE partner_program_applications SET status = 'new' WHERE status = 'received';
UPDATE partner_program_applications SET status = 'declined' WHERE status = 'closed';

ALTER TABLE partner_program_applications ALTER COLUMN reference SET NOT NULL;
ALTER TABLE partner_program_applications ALTER COLUMN idempotency_key SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS partner_program_applications_reference_key
  ON partner_program_applications (reference);

CREATE UNIQUE INDEX IF NOT EXISTS partner_program_applications_idempotency_key
  ON partner_program_applications (idempotency_key);

ALTER TABLE partner_program_applications DROP CONSTRAINT IF EXISTS partner_program_applications_status_check;
ALTER TABLE partner_program_applications
  ADD CONSTRAINT partner_program_applications_status_check
  CHECK (status IN ('new', 'reviewing', 'accepted', 'declined'));

ALTER TABLE partner_program_applications DROP CONSTRAINT IF EXISTS partner_program_applications_sponsor_kind_check;
ALTER TABLE partner_program_applications
  ADD CONSTRAINT partner_program_applications_sponsor_kind_check
  CHECK (sponsor_kind IS NULL OR sponsor_kind IN ('username', 'invitation'));

ALTER TABLE partner_program_applications DROP CONSTRAINT IF EXISTS partner_program_applications_staff_notification_status_check;
ALTER TABLE partner_program_applications
  ADD CONSTRAINT partner_program_applications_staff_notification_status_check
  CHECK (staff_notification_status IN ('pending', 'sending', 'sent', 'failed'));

ALTER TABLE partner_program_applications DROP CONSTRAINT IF EXISTS partner_program_applications_applicant_receipt_status_check;
ALTER TABLE partner_program_applications
  ADD CONSTRAINT partner_program_applications_applicant_receipt_status_check
  CHECK (applicant_receipt_status IN ('pending', 'sending', 'sent', 'failed'));

CREATE TABLE IF NOT EXISTS partner_program_application_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES partner_program_applications (id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_program_application_events_application_idx
  ON partner_program_application_events (application_id, created_at DESC);

ALTER TABLE partner_program_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_program_application_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE partner_program_applications FROM PUBLIC;
REVOKE ALL ON TABLE partner_program_applications FROM anon;
REVOKE ALL ON TABLE partner_program_applications FROM authenticated;
REVOKE ALL ON TABLE partner_program_application_events FROM PUBLIC;
REVOKE ALL ON TABLE partner_program_application_events FROM anon;
REVOKE ALL ON TABLE partner_program_application_events FROM authenticated;

-- END 016_partner_program_application_workflow.sql

-- ===========================================================================
-- BEGIN 017_partner_self_service_registration.sql
-- ===========================================================================

-- Self-service partner registration support.
-- Does not convert or email existing partner_program_applications rows.

ALTER TABLE partners
  ADD COLUMN IF NOT EXISTS last_sign_in_at TIMESTAMPTZ;

ALTER TABLE partner_program_applications
  ADD COLUMN IF NOT EXISTS entry_kind TEXT NOT NULL DEFAULT 'application';

ALTER TABLE partner_program_applications
  ADD COLUMN IF NOT EXISTS partner_id UUID REFERENCES partners (id) ON DELETE SET NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'partner_program_applications_status_check'
  ) THEN
    ALTER TABLE partner_program_applications DROP CONSTRAINT partner_program_applications_status_check;
  END IF;
END $$;

ALTER TABLE partner_program_applications
  ADD CONSTRAINT partner_program_applications_status_check
  CHECK (status IN ('new', 'reviewing', 'accepted', 'declined', 'registered'));

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'partner_program_applications_entry_kind_check'
  ) THEN
    ALTER TABLE partner_program_applications DROP CONSTRAINT partner_program_applications_entry_kind_check;
  END IF;
END $$;

ALTER TABLE partner_program_applications
  ADD CONSTRAINT partner_program_applications_entry_kind_check
  CHECK (entry_kind IN ('application', 'registration'));

CREATE INDEX IF NOT EXISTS partner_program_applications_entry_kind_idx
  ON partner_program_applications (entry_kind, submitted_at DESC);

CREATE INDEX IF NOT EXISTS partners_last_sign_in_idx
  ON partners (last_sign_in_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS partners_active_status_idx
  ON partners (account_status)
  WHERE account_status IS DISTINCT FROM 'dormant';

-- END 017_partner_self_service_registration.sql

-- ===========================================================================
-- BEGIN 018_social_analytics.sql
-- ===========================================================================

-- Private social analytics token storage.
-- Tokens are encrypted by the application before insert. This migration does not
-- grant anon or authenticated roles access. The editorial calendar is not touched.

create table if not exists public.social_oauth_credentials (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('instagram', 'youtube', 'tiktok')),
  provider_user_id text not null,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text,
  expires_at timestamptz,
  scopes text,
  status text not null default 'connected',
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_user_id)
);

create table if not exists public.social_discovered_accounts (
  id uuid primary key default gen_random_uuid(),
  credential_id uuid not null references public.social_oauth_credentials (id) on delete cascade,
  provider text not null check (provider in ('instagram', 'youtube', 'tiktok')),
  external_account_id text not null,
  handle text,
  display_name text,
  profile_url text,
  access_token_ciphertext text,
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (provider, external_account_id)
);

create table if not exists public.social_account_bindings (
  map_id text primary key,
  provider text not null check (provider in ('instagram', 'youtube', 'tiktok')),
  external_account_id text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.social_sync_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  dry_run boolean not null default false,
  status text not null,
  summary jsonb not null default '{}'::jsonb,
  error text
);

create index if not exists social_sync_runs_started_at_idx
  on public.social_sync_runs (started_at desc);

alter table public.social_oauth_credentials enable row level security;
alter table public.social_discovered_accounts enable row level security;
alter table public.social_account_bindings enable row level security;
alter table public.social_sync_runs enable row level security;

revoke all on table public.social_oauth_credentials from anon, authenticated;
revoke all on table public.social_discovered_accounts from anon, authenticated;
revoke all on table public.social_account_bindings from anon, authenticated;
revoke all on table public.social_sync_runs from anon, authenticated;

-- END 018_social_analytics.sql

-- Isolated hardening for CRM tables created without RLS in migration 008.
-- Service role still bypasses RLS for admin writes. Anon/authenticated have no policies.
ALTER TABLE creator_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_inquiries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE creator_applications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE partner_inquiries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE contact_inquiries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE admin_customer_notes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE admin_customer_tags FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE email_deliveries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE partner_audit_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE partner_invitations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE partner_referral_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE partner_ledger_accounts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE partner_payout_batches FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE partner_payout_items FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE partner_exceptions FROM PUBLIC, anon, authenticated;
