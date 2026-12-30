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
