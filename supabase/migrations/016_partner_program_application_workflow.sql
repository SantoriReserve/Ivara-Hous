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
