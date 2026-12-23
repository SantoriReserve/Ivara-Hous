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
