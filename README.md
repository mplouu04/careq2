# CAREQ — Next.js + Supabase

Modern rebuild of the Patient Queue Management System using **Next.js 14**, **Supabase** (PostgreSQL, Auth, Realtime), **Tailwind CSS**, and **shadcn/ui**.

## Features

- Patient check-in (walk-in & appointment)
- Live queue TV board (`/queue`) with bounded polling
- Patient queue tracking (`/patient/track`)
- Appointment booking & patient portal
- Role-specific reception, nursing, and doctor workspaces
- Admin workspace for clinic settings, staff, services, schedules, rooms, and display settings


### 1. Supabase

Use the local `careq_clean` Supabase project and the active chain in [supabase/MIGRATIONS.md](supabase/MIGRATIONS.md). Migrations archived under `supabase/migrations_archive/` describe earlier schemas.

Start the local stack with `supabase start`. For an existing local stack, apply pending migrations with `supabase migration up --local`. Provision fictional local staff with `npm run db:provision-staff` after setting `STAFF_LOCAL_PASSWORD` in `.env.local.staff`. Current staff roles come from `staff_profiles`.

### 2. Environment

Copy `.env.local.example` to `.env.local` and fill in values. See [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md) for:

- Required vs optional variables (validated at startup via Zod in `lib/env.ts`)
- Separate Supabase projects for dev / staging / production
- Cron jobs (reminders + retention purge) and secret rotation

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
CRON_SECRET=
RESEND_API_KEY=          # optional locally
RESEND_FROM_EMAIL=
```

### 3. Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

## Validation

Run `npm test`, `npx tsc --noEmit`, `npm run lint`, and `npm run build`. Playwright uses the local server and fictional Supabase fixtures.

## Routes

| Route | Description |
|-------|-------------|
| `/` | Public landing |
| `/patient/here` | Arrival flow |
| `/queue` | TV queue board (fullscreen) |
| `/login` | Staff login |
| `/dashboard` | Role-specific staff workspace |
| `/admin` | Admin workspace |

## Tech Stack

- Next.js 14 App Router + TypeScript
- Supabase Auth, PostgreSQL, Realtime
- Tailwind CSS + shadcn/ui
- Zod (API validation)
- Vercel (hosting + cron)
- GitHub Actions (CI: lint, test, build)
- Sentry (optional error tracking via `NEXT_PUBLIC_SENTRY_DSN`)
