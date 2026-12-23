# Partner Platform background jobs

## Schedules (Vercel Cron)

Configured in `vercel.json` (UTC):

| Path | Schedule | Purpose |
|------|----------|---------|
| `/api/partner/jobs/approve-commissions` | `15 13 * * *` (13:15 UTC daily) | Move eligible `pending` → `approved` after hold window |
| `/api/partner/jobs/financial-cycle` | `30 13 * * *` (13:30 UTC daily) | Approve, mark payable, refuse live payouts until a provider is accepted, then monitor failures |
| `/api/partner/jobs/dormancy` | `45 13 * * *` (13:45 UTC daily) | Classify inactive partners as `dormant` (does not erase commissions) |

These crons only run after the project is deployed with this `vercel.json`. Until then, jobs exist in code but are **not operating automatically**.

## Authentication

1. **Preferred:** set `CRON_SECRET` in Vercel (Production + Preview). Vercel Cron sends `Authorization: Bearer $CRON_SECRET` on scheduled invocations.
2. **Manual:** signed-in admin with the required role may `POST` the same path (GET rejected for cookie sessions to reduce CSRF risk).

Fails closed: if `CRON_SECRET` is unset, only admin POST works.

## Retries and failure alerts

- Handlers return **500** on unexpected errors so Vercel Cron can retry according to platform behavior.
- Both jobs are **idempotent** (status-guarded updates / dry-run aware dormancy).
- Failures are logged as `[partner/jobs/…]` and written to `partner_audit_events` on success.
- Failed financial-cycle runs return 500 so the scheduler can retry. Success and failure are written to `partner_audit_events`.
- Owner alerts cover a missed 36-hour cycle, initiated unreconciled payouts, and a backlog of open exceptions. Alerts are deduplicated by day and message.
- There is **no** separate PagerDuty/Slack wiring. Check Vercel Cron logs, owner email, and `/admin/partners/exceptions` after private test runs.

## Manual private-test invocation

```bash
# With CRON_SECRET set in the target environment:
curl -X GET "https://YOUR_PRIVATE_HOST/api/partner/jobs/approve-commissions" \
  -H "Authorization: Bearer $CRON_SECRET"

curl -X GET "https://YOUR_PRIVATE_HOST/api/partner/jobs/dormancy?dryRun=1" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Or use the admin UI “run approval now” control on `/admin/partners/commissions`.

## Local script (no schedule)

```bash
npx tsx scripts/run-partner-jobs.mts --job=approve
npx tsx scripts/run-partner-jobs.mts --job=dormancy --dry-run
```

Requires a populated `.env.local` (Vercel CLI secret pull is empty for this account).
