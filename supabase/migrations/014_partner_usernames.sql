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
