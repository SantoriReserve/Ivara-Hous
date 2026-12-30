# Apply migration 013 — Partner Platform

## Correct project

| Item | Value |
|------|--------|
| Vercel project | `ivara-hous` (`prj_DWcSNakx8tE6F8RVeXzgayofEAmJ`) under team `info-22724708s-projects` |
| Production URL | `https://www.ivarahous.com` |
| Supabase project ref (from prior verified Phase 2 connection) | `plwxhpfanbfoomqswhir` |
| Supabase dashboard | `https://supabase.com/dashboard/project/plwxhpfanbfoomqswhir` |

**This environment could not decrypt Vercel secrets** (`vercel env pull` / `vercel env run` returned empty Sensitive values), so the migration was **not** applied from this session and is **not** claimed applied.

## Compatibility review (static)

Migration `supabase/migrations/013_partner_platform.sql`:

- Adds **new** `partner_*` tables only (no drops of customer tables).
- Alters `purchases` with **nullable** `partner_attribution_id` and `attributed_partner_id` — existing customer rows remain valid; existing `purchases_select_own` RLS unchanged.
- Enables RLS on partner tables with partner-own SELECT policies; app writes use service role (bypass).
- Seeds compensation plan + offers + resources with `ON CONFLICT DO NOTHING`.
- Policies are `DROP IF EXISTS` + `CREATE` for safe re-run.
- Does **not** change public nav, checkout for non-attributed sales, or creator dashboard schema beyond the two nullable purchase columns.

## Exact apply steps

1. Open [Supabase SQL Editor](https://supabase.com/dashboard/project/plwxhpfanbfoomqswhir/sql/new) for project `plwxhpfanbfoomqswhir`.
2. Paste the **entire** contents of `supabase/migrations/013_partner_platform.sql`.
3. Run. Expect success (DDL).
4. Verify:

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public' AND table_name LIKE 'partner_%'
ORDER BY 1;

SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'purchases'
  AND column_name IN ('attributed_partner_id', 'partner_attribution_id');

SELECT slug, status, direct_bps, sponsor_l1_bps, sponsor_l2_bps
FROM partner_compensation_plans
WHERE slug = 'digital-cds-v1';
```

5. Locally, with real keys in `.env.local` (do not paste secrets into chat):

```bash
npx tsx scripts/verify-partner-migration-013.mts
```

Expect: `RESULT: Migration 013 verified present on this project.`

## After apply (still private)

1. Create a founder invitation in `/admin/partners/invitations` (after deploying partner code).
2. Keep `PARTNER_PUBLIC_ENROLLMENT_ENABLED=false`, `PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED=false`, `PARTNER_PAYOUTS_ENABLED=false`.
3. Use Stripe **test** keys for any partner-attributed checkout tests.
