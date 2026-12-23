# Ivara Hous

Luxury travel agency website built with **Next.js 15**, **React 19**, **TypeScript**, and **Tailwind CSS**.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Pages

| Route | Description |
|-------|-------------|
| `/` | Home — hero, intro, assessment preview, services, networks, CTA |
| `/about` | About Ivara Hous |
| `/services` | All six services |
| `/creator-application` | Creator application form |
| `/partner-with-us` | Partnership inquiry form |
| `/creative-partner-application` | Creative partner form |
| `/creator-development-assessment` | Multi-step assessment + results |
| `/contact` | Contact form |

## Project Structure

```
src/
├── app/                    # Pages & API routes
│   └── api/                # Form submission stubs (ready for integrations)
├── components/
│   ├── assessment/         # Multi-step assessment & results
│   ├── forms/              # Reusable form components
│   ├── home/               # Homepage sections
│   ├── layout/             # Header, Footer, PageHero
│   └── ui/                 # Button, LuxuryImage, etc.
└── lib/
    ├── constants.ts        # Nav, site name
    ├── services.ts         # Service copy (single source of truth)
    ├── assessment.ts       # Assessment steps & scoring
    └── api-response.ts     # API helpers + integration TODOs
```

## Customization

- **Images**: Add or swap files in `public/images/` and update mappings in `src/lib/images.ts`.
- **Copy**: Update `src/lib/services.ts` and section components.
- **Colors & fonts**: `tailwind.config.ts` and `src/app/layout.tsx` (Google Fonts).

## Future Integrations

API routes in `src/app/api/` log submissions and return success responses. Wire up in `src/lib/api-response.ts`:

- **Notion** — store form submissions
- **Email** — Resend / SendGrid notifications
- **Stripe** — $150 Creator Development Plan checkout (`price_1Tl9tSB9ITza2mkkJQKtbXWr`; optional `STRIPE_PRICE_ID` env override)
- **OpenAI** — real assessment scoring

## Partner Platform (private)

Invite-only partner distribution layer. Public enrollment and live payouts stay off by default.

- Docs: [docs/partner-platform.md](docs/partner-platform.md)
- Migration: `supabase/migrations/013_partner_platform.sql`
- Routes: `/partners/*` (no public nav links), admin `/admin/partners/*`
- Tests: `npm run test:partner`

## Social Tracker sync (private)

Official Instagram, YouTube, and TikTok analytics sync into the existing Notion Social Tracker. It does not scrape, and it does not write until `SOCIAL_SYNC_ENABLED=true`.

- Setup: [docs/social-analytics.md](docs/social-analytics.md)
- Admin: `/admin/social`
- Migration: `supabase/migrations/018_social_analytics.sql`
- Tests: `npm run test:social`

## Build

```bash
npm run build
npm start
```
